const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("sequence-creator", () => {
  let workspaceElement, editor, editorElement, mainModule, view;

  beforeEach(async (t) => {
    workspaceElement = lumine.views.getView(lumine.workspace);
    globalThis.attachToDOM(workspaceElement);
    editor = await lumine.workspace.open();
    editorElement = lumine.views.getView(editor);

    // The package defers activation until one of its commands is dispatched.
    const activation = lumine.packages.activatePackage("sequence-creator");
    lumine.commands.dispatch(editorElement, "sequence-creator:open");
    mainModule = (await activation).mainModule;
    t.mock.method(mainModule, "exec");
    view = mainModule.view;
  });

  async function confirmSequence() {
    const calls = mainModule.exec.mock.callCount();
    lumine.commands.dispatch(view.element, "core:confirm");
    assert.equal(mainModule.exec.mock.callCount(), calls + 1);
    await mainModule.exec.mock.calls.at(-1).result;
  }

  async function runSequence(input) {
    view.setText(input);
    await confirmSequence();
  }

  function placeCursors() {
    editor.setText("x\nx\nx\n");
    editor.setCursorBufferPosition([0, 1]);
    editor.addCursorAtBufferPosition([1, 1]);
    editor.addCursorAtBufferPosition([2, 1]);
  }

  it("opens the modal panel on sequence-creator:open", () => {
    assert.equal(view.isVisible(), true);
    assert.equal(view.element.classList.contains("select-list"), false);
    assert.equal(view.inputDialog.getContentElement(), view.preview);
    assert.equal(view.getText(), "");
    assert.equal(view.textEditor.getModel().getPlaceholderText(), "Examples: 01+2, aa+2, 1^2, 2!");
  });

  it("preserves its draft and resumes the preview after reopening", () => {
    view.setText("01+2");
    view.hide();
    mainModule.open(editor);
    assert.equal(view.getText(), "01+2");
    assert.equal(view.simulator.textContent, "01");
    assert.equal(view.preview.hidden, false);
  });

  it("closes the modal panel on core:cancel", () => {
    lumine.commands.dispatch(view.element, "core:cancel");
    assert.equal(view.isVisible(), false);
  });

  it("rejects an oversized draft before reading while leaving it editable", async (t) => {
    view.setText("x".repeat(4097));
    const model = view.textEditor.getModel();
    const read = t.mock.method(model, "getText", () => {
      throw new Error("Oversized input read");
    });
    view.handleEdit();
    view.handleDone();
    assert.equal(read.mock.callCount(), 0);
    assert.equal(view.isVisible(), true);
    assert.equal(model.getBuffer().getLength(), 4097);
    await view.inputDialog.updateComponent();
    assert.ok(view.element.textContent.includes("4096"));
    read.mock.restore();
    view.setText("1");
    view.handleDone();
    assert.equal(editor.getText(), "1");
  });

  it("checks padding expansion before padStart allocation", (t) => {
    const pad = t.mock.method(String.prototype, "padStart", () => {
      throw new Error("Unbounded padding");
    });
    assert.throws(
      () => mainModule.leftPadding("1", Number.MAX_SAFE_INTEGER, "0"),
      (error) => error instanceof Error && /Padded item/.test(error.message),
    );
    assert.equal(pad.mock.callCount(), 0);
  });

  it("prepares every value before editing when a late unary item exceeds the limit", async () => {
    lumine.config.set("sequence-creator.alphabetSequence", "x");
    const original = Array(10).fill("old").join("\n");
    editor.setText(original);
    editor.setSelectedBufferRanges(
      Array.from({ length: 10 }, (_, row) => [
        [row, 0],
        [row, 3],
      ]),
    );
    const ranges = editor.getSelectedBufferRanges();
    view.setText("x+150000");
    await mainModule.exec("x+150000");
    assert.equal(editor.getText(), original);
    assert.deepEqual(editor.getSelectedBufferRanges(), ranges);
    assert.equal(view.isVisible(), true);
    assert.ok(view.inputDialog.getStatus().message.includes("Generated item"));
  });

  it("rejects aggregate output and cancels prepared work when the target changes", async (t) => {
    const original = Array(10).fill("old").join("\n");
    editor.setText(original);
    editor.setSelectedBufferRanges(
      Array.from({ length: 10 }, (_, row) => [
        [row, 0],
        [row, 3],
      ]),
    );
    view.setText("1");
    const text = "x".repeat(1024 * 1024);
    const calculate = t.mock.method(mainModule, "calculateValue", () => text);
    await mainModule.exec("1");
    assert.equal(editor.getText(), original);
    assert.ok(view.inputDialog.getStatus().message.includes("Complete generated sequence"));
    calculate.mock.restore();
    let now = 0;
    t.mock.method(performance, "now", () => (now += 5));
    const pending = mainModule.exec("1");
    editor.setCursorBufferPosition([0, 0]);
    await pending;
    assert.equal(editor.getText(), original);
    assert.ok(view.inputDialog.getStatus().message.includes("changed"));
  });

  describe("sequence insertion", () => {
    it("inserts an incrementing number sequence at each cursor", async () => {
      placeCursors();
      await runSequence("1");
      assert.equal(editor.getText(), "x1\nx2\nx3\n");
      assert.equal(view.isVisible(), false);
    });

    it("supports a custom step", async () => {
      placeCursors();
      await runSequence("10+2");
      assert.equal(editor.getText(), "x10\nx12\nx14\n");
    });

    it("supports decrementing sequences", async () => {
      placeCursors();
      await runSequence("5-2");
      assert.equal(editor.getText(), "x5\nx3\nx1\n");
    });

    it("supports padding", async () => {
      placeCursors();
      await runSequence("27+3:0>4");
      assert.equal(editor.getText(), "x0027\nx0030\nx0033\n");
    });

    it("supports a custom radix", async () => {
      placeCursors();
      await runSequence("10+1#16");
      assert.equal(editor.getText(), "xa\nxb\nxc\n");
    });

    it("waits for confirmation when sequence preparation yields before applying edits", async (t) => {
      placeCursors();
      let now = 0;
      const clock = t.mock.method(performance, "now", () => (now += 5));
      const completion = runSequence("10+1#16");
      assert.equal(typeof mainModule.exec.mock.calls.at(-1).result?.then, "function");
      assert.equal(editor.getText(), "x\nx\nx\n");
      assert.equal(view.isVisible(), true);
      clock.mock.restore();
      await completion;
      assert.equal(editor.getText(), "xa\nxb\nxc\n");
      assert.equal(view.isVisible(), false);
    });

    it("supports repeat counts", async () => {
      placeCursors();
      await runSequence("1^2");
      assert.equal(editor.getText(), "x1\nx1\nx2\n");
    });

    it("inserts alphabetic sequences", async () => {
      placeCursors();
      await runSequence("a+2");
      assert.equal(editor.getText(), "xa\nxc\nxe\n");
    });

    it("replaces selected text with the sequence values", async () => {
      editor.setText("foo\nbar\nbaz\n");
      editor.setSelectedBufferRanges([
        [
          [0, 0],
          [0, 3],
        ],
        [
          [1, 0],
          [1, 3],
        ],
        [
          [2, 0],
          [2, 3],
        ],
      ]);
      await runSequence("7");
      assert.equal(editor.getText(), "7\n8\n9\n");
    });
  });

  describe("preview simulation", () => {
    it("hides a stale preview immediately for an oversized edit and restores it after correction", async (t) => {
      placeCursors();
      view.setText("1");
      await conditionPromise(() => !view.editTimer);
      assert.equal(view.simulator.textContent, "1, 2, 3");
      const model = view.textEditor.getModel();
      const read = t.mock.method(model, "getText", () => {
        throw new Error("Oversized input read");
      });
      view.setText("x".repeat(4097));
      assert.equal(view.preview.hidden, true);
      await view.inputDialog.updateComponent();
      assert.ok(view.element.textContent.includes("4096"));
      assert.equal(read.mock.callCount(), 0);
      read.mock.restore();
      view.setText("5");
      await conditionPromise(() => !view.editTimer);
      assert.equal(view.preview.hidden, false);
      assert.equal(view.simulator.textContent, "5, 6, 7");
    });

    it("shows a preview of the sequence while typing", async () => {
      placeCursors();
      view.setText("1+1");
      await conditionPromise(() => !view.editTimer);
      assert.equal(view.simulator.textContent, "1, 2, 3");
    });

    it("caps the preview at the configured length", async () => {
      lumine.config.set("sequence-creator.simulateCursorLength", 2);
      placeCursors();
      view.setText("1");
      await conditionPromise(() => !view.editTimer);
      assert.equal(view.simulator.textContent, "1, 2, ...");
    });

    it("reports invalid input as an error", async () => {
      view.setText("1+1#99");
      await conditionPromise(() => !view.editTimer);
      assert.equal(view.inputDialog.getStatus().type, "error");
      assert.equal(view.preview.hidden, true);
    });
  });

  describe("repeat bucket preview and insertion", () => {
    for (const [input, expected] of [
      ["1^2", ["1", "1", "2", "2", "3"]],
      ["a^2", ["a", "a", "b", "b", "c"]],
      ["1^10000000", ["1", "1", "1"]],
      ["a^10000000", ["a", "a", "a"]],
      ["X-2^10000000", ["X", "X", "X", "X"]],
    ]) {
      it(`previews, confirms and undoes the repeated values for ${input}`, async () => {
        if (input.startsWith("X")) lumine.config.set("sequence-creator.alphabetSequence", "xyz");
        const original = Array(expected.length).fill("old").join("\n");
        editor.setText(original);
        editor.setSelectedBufferRanges(
          Array.from({ length: expected.length }, (_, row) => [
            [row, 0],
            [row, 3],
          ]),
        );
        editor.getBuffer().clearUndoStack();
        view.setText(input);
        await conditionPromise(() => !view.editTimer);
        assert.equal(view.simulator.textContent, expected.join(", "));
        await confirmSequence();
        assert.equal(editor.getText(), expected.join("\n"));
        assert.equal(view.isVisible(), false);
        editor.undo();
        assert.equal(editor.getText(), original);
      });
    }
  });

  describe("configured alphabet rollover", () => {
    beforeEach(() => {
      editor.setText("\n\n");
      editor.setCursorBufferPosition([0, 0]);
      editor.addCursorAtBufferPosition([1, 0]);
      editor.addCursorAtBufferPosition([2, 0]);
    });

    it("uses the configured first letter when a lowercase sequence rolls over", async () => {
      lumine.config.set("sequence-creator.alphabetSequence", "xyz");
      await runSequence("z+");
      assert.equal(editor.getText(), "z\nxx\nxy");
      assert.equal(view.isVisible(), false);
    });

    it("preserves uppercase through the configured rollover", async () => {
      lumine.config.set("sequence-creator.alphabetSequence", "xyz");
      await runSequence("Z+");
      assert.equal(editor.getText(), "Z\nXX\nXY");
    });

    it("uses the configured first letter for a carry across multiple positions", async () => {
      lumine.config.set("sequence-creator.alphabetSequence", "xyz");
      await runSequence("zz+");
      assert.equal(editor.getText(), "zz\nxxx\nxxy");
    });

    it("preserves the configured order instead of selecting the Latin alphabet", async () => {
      lumine.config.set("sequence-creator.alphabetSequence", "cba");
      await runSequence("a+");
      assert.equal(editor.getText(), "a\ncc\ncb");
    });

    it("shows the same configured rollover in the preview and insertion", async () => {
      lumine.config.set("sequence-creator.alphabetSequence", "xyz");
      view.setText("z+");
      await conditionPromise(() => !view.editTimer);
      assert.equal(view.simulator.textContent, "z, xx, xy");
      await confirmSequence();
      assert.equal(editor.getText(), "z\nxx\nxy");
    });

    it("preserves rollover with the default alphabet", async () => {
      await runSequence("z+");
      assert.equal(editor.getText(), "z\naa\nab");
    });

    it("keeps an empty configured alphabet invalid for character sequences", async () => {
      lumine.config.set("sequence-creator.alphabetSequence", "");
      await runSequence("z+");
      assert.equal(editor.getText(), "\n\n");
      assert.equal(view.inputDialog.getStatus().type, "error");
      assert.ok(view.inputDialog.getStatus().message.includes("not in the configured alphabet"));
      assert.equal(view.isVisible(), true);
    });
  });

  describe("alphabetic decrement and wrapping", () => {
    function selectEntries(count) {
      editor.setText(Array(count).fill("old").join("\n"));
      editor.setSelectedBufferRanges(
        Array.from({ length: count }, (_, row) => [
          [row, 0],
          [row, 3],
        ]),
      );
    }

    it("borrows from a longer alphabetic value before continuing downward", async () => {
      selectEntries(3);
      await runSequence("aa-");
      assert.equal(editor.getText(), "aa\nz\ny");
    });

    it("wraps below the first default character", async () => {
      selectEntries(4);
      await runSequence("b-");
      assert.equal(editor.getText(), "b\na\nz\ny");
    });

    it("wraps through the configured alphabet in its configured order", async () => {
      lumine.config.set("sequence-creator.alphabetSequence", "xyz");
      selectEntries(4);
      await runSequence("x-");
      assert.equal(editor.getText(), "x\nz\ny\nx");
    });

    it("retains uppercase while borrowing", async () => {
      selectEntries(3);
      await runSequence("AA-");
      assert.equal(editor.getText(), "AA\nZ\nY");
    });

    it("preserves custom steps and repeat counts while wrapping", async () => {
      lumine.config.set("sequence-creator.alphabetSequence", "xyz");
      selectEntries(6);
      await runSequence("X-2^2");
      assert.equal(editor.getText(), "X\nX\nY\nY\nZ\nZ");
    });

    it("supports a negative increment step through the wrap boundary", async () => {
      selectEntries(4);
      await runSequence("a+-1");
      assert.equal(editor.getText(), "a\nz\ny\nx");
    });

    it("retains the aligned character case when a mixed-case value borrows", async () => {
      selectEntries(3);
      await runSequence("aC-3");
      assert.equal(editor.getText(), "aC\nZ\nW");
    });

    it("uses wrapping in the preview and replaces selections in one undo step", async () => {
      lumine.config.set("sequence-creator.alphabetSequence", "xyz");
      selectEntries(4);
      editor.getBuffer().clearUndoStack();
      view.setText("x-");
      await conditionPromise(() => !view.editTimer);
      assert.equal(view.simulator.textContent, "x, z, y, x");
      await confirmSequence();
      assert.equal(editor.getText(), "x\nz\ny\nx");
      editor.undo();
      assert.equal(editor.getText(), "old\nold\nold\nold");
    });

    it("supports positive steps with a single-character alphabet", async () => {
      lumine.config.set("sequence-creator.alphabetSequence", "x");
      selectEntries(3);
      await runSequence("x+2");
      assert.equal(editor.getText(), "x\nxxx\nxxxxx");
    });

    it("wraps a single-character alphabet without changing uppercase", async () => {
      lumine.config.set("sequence-creator.alphabetSequence", "x");
      selectEntries(3);
      await runSequence("X-");
      assert.equal(editor.getText(), "X\nX\nX");
    });

    it("reports an unrepresentable unary output without changing selections", async () => {
      lumine.config.set("sequence-creator.alphabetSequence", "x");
      selectEntries(3);
      view.setText(`x+1${"0".repeat(100)}`);
      await conditionPromise(() => !view.editTimer);
      assert.equal(view.inputDialog.getStatus().type, "error");
      await confirmSequence();
      assert.equal(editor.getText(), "old\nold\nold");
      assert.equal(view.isVisible(), true);
    });
  });
});
