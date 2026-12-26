const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("sequence-creator initialization cleanup", () => {
  let pack;

  beforeEach(async () => {
    if (lumine.packages.getLoadedPackage("sequence-creator"))
      await lumine.packages.unloadPackage("sequence-creator", { serialize: false });
    pack = lumine.packages.loadPackage("sequence-creator");
    pack.initializeForExternalUse("initialization cleanup spec");
    assert.equal(pack.mainActivationStarted, false);
  });

  afterEach(async () => {
    if (lumine.packages.getLoadedPackage("sequence-creator"))
      await lumine.packages.unloadPackage("sequence-creator", { serialize: false });
  });

  it("deactivates before activation and can activate afterwards", async () => {
    const scope = pack.lifecycleContext.subscriptions;
    await assert.doesNotReject(pack.deactivate());
    assert.equal(scope.disposed, true);
    const active = await lumine.packages.activatePackage("sequence-creator");
    assert.equal(active.mainActivated, true);
    assert.equal(active.lifecycleContext.subscriptions.disposed, false);
  });

  it("unloads an initialized main before activation", async () => {
    const scope = pack.lifecycleContext.subscriptions;
    await assert.doesNotReject(
      lumine.packages.unloadPackage("sequence-creator", { serialize: false }),
    );
    assert.equal(scope.disposed, true);
    assert.equal(lumine.packages.getLoadedPackage("sequence-creator"), undefined);
  });
});
