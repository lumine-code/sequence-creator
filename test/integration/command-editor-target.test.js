const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Sequence Creator command editor targets", () => {
  let first, second, firstPane, secondPane, main;

  beforeEach(async (t) => {
    for (const operation of ["openExternal", "openPath", "showItemInFolder", "openApplication"]) {
      t.mock.method(lumine.shell, operation, async () => {});
    }
    t.mock.method(lumine.application, "openWindow", async () => {});
    globalThis.attachToDOM(lumine.workspace.getElement());
    first = await lumine.workspace.open();
    firstPane = lumine.workspace.paneForItem(first);
    secondPane = firstPane.splitRight();
    second = await lumine.workspace.open();
    for (const editor of [first, second]) {
      editor.setText("x\nx\n");
      editor.setCursorBufferPosition([0, 1]);
      editor.addCursorAtBufferPosition([1, 1]);
    }
    firstPane.activate();
    assert.equal(lumine.workspace.getActiveTextEditor(), first);
    main = (await lumine.packages.activatePackage("sequence-creator")).mainModule;
    t.mock.method(main, "exec");
  });

  afterEach(async () => {
    if (lumine.packages.isPackageLoaded("sequence-creator"))
      await lumine.packages.unloadPackage("sequence-creator");
    first?.destroy();
    second?.destroy();
    await lumine.fileWatchClient.settlePendingTeardown();
  });

  async function confirm(target, movePane) {
    lumine.commands.dispatch(target, "sequence-creator:open");
    movePane?.activate();
    await Promise.resolve();
    assert.equal(main.view.isVisible(), true);
    main.view.setText("7");
    lumine.commands.dispatch(main.view.element, "core:confirm");
    assert.equal(main.exec.mock.callCount(), 1);
    await main.exec.mock.calls.at(-1).result;
  }

  it("inserts into the inactive split editor that invoked the command", async () => {
    await confirm(second.element);
    assert.equal(second.getText(), "x7\nx8\n");
    assert.equal(first.getText(), "x\nx\n");
  });

  it("keeps the initiating editor while queued modal construction runs", async () => {
    await confirm(first.element, secondPane);
    assert.equal(first.getText(), "x7\nx8\n");
    assert.equal(second.getText(), "x\nx\n");
  });

  it("does not open a dialog from an unrelated workspace target", async () => {
    assert.equal(
      lumine.commands.canDispatch(lumine.workspace.getElement(), "sequence-creator:open"),
      false,
    );
    lumine.commands.dispatch(lumine.workspace.getElement(), "sequence-creator:open");
    await Promise.resolve();
    assert.equal(main.views.size, 0);
    assert.equal(first.getText(), "x\nx\n");
    assert.equal(second.getText(), "x\nx\n");
  });
  it("leaves readonly editors outside the command and shortcut scope", () => {
    const target = first.getElement();
    assert.ok(
      lumine.keymaps.findKeyBindings({ target, command: "sequence-creator:open" }).length > 0,
    );
    target.setAttribute("readonly", "");
    assert.equal(lumine.commands.canDispatch(target, "sequence-creator:open"), false);
    assert.equal(
      lumine.keymaps.findKeyBindings({ target, command: "sequence-creator:open" }).length,
      0,
    );
  });
});
