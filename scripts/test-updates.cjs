const { test } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { createUpdateService, CHECK_INTERVAL } = require("../update-service.cjs");
function fixture(packaged = true) {
  const updater = new EventEmitter(), callbacks = {}, messages = [], notifications = [];
  let checks = 0, downloads = 0, installs = 0;
  updater.checkForUpdates = async () => { checks++; updater.emit("update-not-available"); };
  updater.downloadUpdate = async () => { downloads++; updater.emit("update-downloaded", { version: "0.3.0" }); };
  updater.quitAndInstall = () => installs++;
  const timers = {
    setTimeout(fn, delay) { callbacks.start = fn; callbacks.startDelay = delay; return 1; },
    setInterval(fn, delay) { callbacks.repeat = fn; callbacks.repeatDelay = delay; return 2; },
    clearTimeout(id) { callbacks.timeoutCleared = id; }, clearInterval(id) { callbacks.intervalCleared = id; }
  };
  const service = createUpdateService({ updater, packaged, timers, onStatus: s => messages.push(s), notify: v => notifications.push(v) });
  return { service, updater, callbacks, messages, notifications, counts: () => ({ checks, downloads, installs }) };
}
test("startup, four-hour schedule, deduplication and shutdown", async () => {
  const f = fixture(); f.service.start(); f.service.start();
  assert.equal(f.callbacks.startDelay, 15000);
  assert.equal(f.callbacks.repeatDelay, 4 * 60 * 60 * 1000);
  assert.equal(CHECK_INTERVAL, f.callbacks.repeatDelay);
  f.callbacks.start(); await f.service.check();
  assert.equal(f.counts().checks, 1);
  f.callbacks.repeat(); await f.service.check();
  assert.equal(f.counts().checks, 2);
  assert.equal(f.service.getStatus().state, "current");
  f.service.stop(); assert.equal(f.callbacks.timeoutCleared, 1); assert.equal(f.callbacks.intervalCleared, 2);
});
test("available notification once, explicit download, downloaded state survives checks", async () => {
  const f = fixture();
  f.updater.checkForUpdates = async () => f.updater.emit("update-available", { version: "0.3.0" });
  await f.service.check(); await f.service.check();
  assert.deepEqual(f.notifications, ["0.3.0"]);
  assert.equal(f.counts().downloads, 0);
  assert.throws(() => f.service.install(), /Сначала загрузи/);
  await Promise.all([f.service.download(), f.service.download()]);
  assert.equal(f.counts().downloads, 1);
  await f.service.check(); assert.equal(f.service.getStatus().state, "downloaded");
  f.service.install(); assert.equal(f.counts().installs, 1);
  assert.equal(f.updater.autoInstallOnAppQuit, false);
});
test("network failure is recoverable, download can retry", async () => {
  const f = fixture();
  f.updater.checkForUpdates = async () => { f.updater.emit("error", new Error("offline")); throw new Error("offline"); };
  assert.equal((await f.service.check()).state, "error");
  f.updater.checkForUpdates = async () => f.updater.emit("update-available", { version: "0.3.0" });
  await f.service.check();
  f.updater.downloadUpdate = async () => { throw new Error("offline"); };
  assert.equal((await f.service.download()).state, "available");
  f.updater.downloadUpdate = async () => f.updater.emit("update-downloaded", { version: "0.3.0" });
  assert.equal((await f.service.download()).state, "downloaded");
});
test("development builds never poll GitHub", async () => {
  const f = fixture(false); f.service.start();
  assert.equal(f.callbacks.repeat, undefined);
  assert.equal((await f.service.check()).state, "unavailable");
  assert.equal(f.counts().checks, 0);
});
