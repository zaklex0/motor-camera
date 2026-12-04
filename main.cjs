const { app, BrowserWindow, ipcMain, dialog, shell, session } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { autoUpdater } = require("electron-updater");
const { startServer } = require("./server.cjs");
const { getNetworks, networkInfo } = require("./network.cjs");
const { CameraService } = require("./camera-service.cjs");
let window, server, camera, recording, preferences = {};
const recordings = new Set();
const dataPath = () => app.getPath("userData");
const prefPath = () => path.join(dataPath(), "preferences.json");
const nativePath = () => app.isPackaged ? path.join(process.resourcesPath, "native") : path.join(__dirname, "native", "bin");
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => { window?.show(); window?.focus(); });
  app.whenReady().then(start).catch(error => {
    dialog.showErrorBox("Не удалось запустить «Кадр»", error.message);
    app.quit();
  });
}
function handle(channel, callback) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!window || event.sender !== window.webContents || !event.senderFrame.url.startsWith(server.url + "/")) {
      throw new Error("Недопустимый источник команды");
    }
    return callback(...args);
  });
}
async function openServer() {
  const networks = getNetworks();
  const host = networks.find(item => item.address === preferences.host)?.address || networks[0]?.address;
  if (!host) throw new Error("Подключи ПК к Ethernet или Wi-Fi и снова открой приложение.");
  for (let offset = 0; offset < 10; offset += 2) {
    try {
      server = await startServer({ dataDir: dataPath(), host, httpPort: 8787 + offset, httpsPort: 8788 + offset });
      return;
    } catch (error) { if (error.code !== "EADDRINUSE") throw error; }
  }
  throw new Error("Порты 8787–8806 заняты. Закрой другие экземпляры «Кадра».");
}
async function start() {
  try { preferences = JSON.parse(fs.readFileSync(prefPath(), "utf8")); } catch {}
  await openServer();
  camera = new CameraService(nativePath());
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  window = new BrowserWindow({
    width: 1440, height: 980, minWidth: 1000, minHeight: 740,
    title: "Кадр", backgroundColor: "#151713", autoHideMenuBar: true,
    icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false,
      backgroundThrottling: false }
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url === server.url + "/guide.html") {
      const guide = new BrowserWindow({ width: 850, height: 900, parent: window, autoHideMenuBar: true,
        webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false } });
      guide.loadURL(url);
      guide.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    }
    if (url === "https://github.com/zaklex0/kadr-camera/releases") shell.openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => { if (!url.startsWith(server.url + "/")) event.preventDefault(); });
  handle("app:info", () => ({ version: app.getVersion(), packaged: app.isPackaged, networks: getNetworks(),
    subnet: networkInfo(server.host).cidr, host: server.host, nativeAvailable: fs.existsSync(path.join(nativePath(), "x64", "kadr-camera.dll")) }));
  handle("app:network", async address => {
    if (recording) throw new Error("Сначала останови запись");
    if (!getNetworks().some(item => item.address === address)) throw new Error("Сеть недоступна");
    camera.stop();
    await stopRecording();
    preferences.host = address;
    fs.writeFileSync(prefPath(), JSON.stringify(preferences));
    await server.close(); await openServer();
    setImmediate(() => window.loadURL(server.url));
    return true;
  });
  handle("camera:start", async format => { await camera.start(format.width, format.height, format.fps); return true; });
  handle("camera:frame", data => camera.frame(data));
  handle("camera:stop", () => { camera.stop(); return true; });
  handle("record:start", async extension => {
    if (recording) throw new Error("Запись уже идёт");
    if (!["webm", "mp4"].includes(extension)) throw new Error("Недопустимый формат записи");
    const result = await dialog.showSaveDialog(window, {
      title: "Сохранить запись",
      defaultPath: path.join(app.getPath("videos"), "Кадр-" + new Date().toISOString().replaceAll(":", "-") + "." + extension),
      filters: [{ name: "Видео", extensions: [extension] }]
    });
    if (result.canceled) return false;
    recording = await fs.promises.open(result.filePath, "w");
    return true;
  });
  handle("record:chunk", async data => {
    if (!recording || !(data instanceof Uint8Array) || data.byteLength > 64 * 1024 * 1024) throw new Error("Запись недоступна");
    const file = recording;
    const operation = file.writeFile(data);
    recordings.add(operation);
    try { await operation; } finally { recordings.delete(operation); }
    return true;
  });
  handle("record:stop", stopRecording);
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  const updateStatus = data => { if (!window.isDestroyed()) window.webContents.send("update:status", data); };
  autoUpdater.on("error", error => updateStatus({ state: "error", text: error.message }));
  autoUpdater.on("update-not-available", () => updateStatus({ state: "current", text: "Установлена последняя версия" }));
  autoUpdater.on("download-progress", progress => updateStatus({ state: "progress", text: "Загрузка обновления " + Math.round(progress.percent) + "%" }));
  autoUpdater.on("update-downloaded", () => updateStatus({ state: "downloaded", text: "Обновление готово к установке" }));
  handle("update:check", async () => {
    if (!app.isPackaged) return { text: "Проверка обновлений доступна в установленной версии" };
    const result = await autoUpdater.checkForUpdates();
    if (result && result.updateInfo.version !== app.getVersion()) {
      const answer = await dialog.showMessageBox(window, { type: "question", buttons: ["Загрузить", "Позже"],
        message: "Доступна версия " + result.updateInfo.version, detail: "Загрузить обновление с GitHub?" });
      if (answer.response === 0) await autoUpdater.downloadUpdate();
    }
    return { text: "Проверка завершена" };
  });
  handle("update:install", () => {
    if (recording) throw new Error("Сначала останови запись");
    camera.stop();
    autoUpdater.quitAndInstall();
  });
  window.on("close", event => {
    if (recording) {
      event.preventDefault();
      dialog.showMessageBox(window, { message: "Останови запись перед закрытием приложения." });
    }
  });
  window.on("closed", () => { camera.stop(); app.quit(); });
  await window.loadURL(server.url);
}
async function stopRecording() {
  await Promise.allSettled([...recordings]);
  if (recording) { const file = recording; recording = null; await file.close(); }
  return true;
}
app.on("before-quit", () => { camera?.stop(); server?.close(); });
