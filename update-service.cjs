const CHECK_INTERVAL = 4 * 60 * 60 * 1000;

function createUpdateService({ updater, packaged, onStatus, notify, timers = globalThis }) {
  let status = { state: "idle", text: "Автопроверка обновлений каждые 4 часа" };
  let checking, downloading, startupTimer, intervalTimer;
  const notified = new Set();
  const publish = next => { status = next; onStatus({ ...status }); };
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  updater.on("update-available", info => {
    publish({ state: "available", version: info.version, text: "Доступна новая версия «Кадра» " + info.version });
    if (!notified.has(info.version)) {
      notified.add(info.version);
      try { notify(info.version); } catch { /* The in-app banner remains available. */ }
    }
  });
  updater.on("update-not-available", () => publish({ state: "current", text: "Установлена последняя версия" }));
  updater.on("download-progress", progress => publish({ ...status, state: "progress", text: "Загрузка обновления " + Math.round(progress.percent) + "%" }));
  updater.on("update-downloaded", info => publish({ state: "downloaded", version: info.version, text: "Версия " + info.version + " готова к установке" }));
  // electron-updater emits errors as well as rejecting its operation promise.
  updater.on("error", () => {});
  const getStatus = () => ({ ...status });
  function check() {
    if (!packaged) {
      publish({ state: "unavailable", text: "Проверка обновлений доступна в установленной версии" });
      return Promise.resolve(getStatus());
    }
    if (checking) return checking;
    if (downloading || status.state === "downloaded") return Promise.resolve(getStatus());
    const previous = getStatus();
    publish({ ...previous, state: "checking", text: "Проверка обновлений…" });
    checking = Promise.resolve().then(() => updater.checkForUpdates()).then(() => getStatus()).catch(error => {
      publish({ ...previous, state: previous.state === "available" ? "available" : "error", text: "Не удалось проверить обновления: " + error.message });
      return getStatus();
    }).finally(() => { checking = null; });
    return checking;
  }
  function download() {
    if (downloading) return downloading;
    if (status.state !== "available") return Promise.resolve(getStatus());
    const available = getStatus();
    publish({ ...available, state: "progress", text: "Загрузка обновления…" });
    downloading = Promise.resolve().then(() => updater.downloadUpdate()).then(() => getStatus()).catch(error => {
      publish({ ...available, text: "Не удалось загрузить обновление: " + error.message });
      return getStatus();
    }).finally(() => { downloading = null; });
    return downloading;
  }
  return {
    getStatus, check, download,
    install() {
      if (status.state !== "downloaded") throw new Error("Сначала загрузи обновление");
      updater.quitAndInstall();
    },
    start() {
      if (!packaged || intervalTimer !== undefined) return;
      startupTimer = timers.setTimeout(() => { void check(); }, 15000);
      intervalTimer = timers.setInterval(() => { void check(); }, CHECK_INTERVAL);
    },
    stop() { timers.clearTimeout(startupTimer); timers.clearInterval(intervalTimer); intervalTimer = undefined; }
  };
}
module.exports = { createUpdateService, CHECK_INTERVAL };
