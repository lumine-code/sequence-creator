const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("sequence dialogs in editor windows", () => {
  beforeEach(async () => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    await lumine.packages.activatePackage("sequence-creator");
  });
  afterEach(async () => {
    await lumine.packages.deactivatePackage("sequence-creator");
    await lumine.workspace.discardEditorWindows();
  });
  it("keeps previews and insertion cursors owned by their invoking windows", async (t) => {
    const workspace = lumine.workspace;
    const first = await workspace.open();
    const extra = await workspace.openEditorWindow({ show: false });
    const second = workspace.buildTextEditor();
    extra.getEditorContainer().getActivePane().activateItem(second, { activatePane: true });
    await lumine.commands.dispatch(first.getElement(), "sequence-creator:open");
    await lumine.commands.dispatch(second.getElement(), "sequence-creator:open");
    const main = lumine.packages.getActivePackage("sequence-creator").mainModule;
    t.mock.method(main, "exec");
    await conditionPromise(() => main.views.size === 2);
    const local = main.views.get(workspace.getMainWindow()).view;
    const remote = main.views.get(extra).view;
    assert.equal(local.isVisible(), true);
    assert.equal(remote.element.ownerDocument, extra.getDocument());
    local.setText("10");
    remote.setText("20");
    lumine.commands.dispatch(remote.textEditor, "core:confirm");
    assert.equal(main.exec.mock.callCount(), 1);
    await main.exec.mock.calls.at(-1).result;
    assert.equal(second.getText(), "20");
    assert.equal(first.getText(), "");
    assert.equal(local.getText(), "10");
    assert.equal(local.isVisible(), true);
  });
});
