const { app, BrowserWindow, ipcMain, dialog, shell, session, Notification } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { autoUpdater } = require("electron-updater");
const { createUpdateService } = require("./update-service.cjs");
const { startServer } = require("./server.cjs");
const { getNetworks, networkInfo } = require("./network.cjs");
const { CameraService } = require("./camera-service.cjs");
// Keep the existing profile and trusted certificates across the Motor rename.
app.setName("kadr-camera");
let window, server, camera, recording, updates, preferences = {};
const recordings = new Set();
const dataPath = () => app.getPath("userData");
const prefPath = () => path.join(dataPath(), "preferences.json");
const nativePath = () => app.isPackaged ? path.join(process.resourcesPath, "native") : path.join(__dirname, "native", "bin");
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => { window?.show(); window?.focus(); });
  app.whenReady().then(start).catch(error => {
    dialog.showErrorBox("Не удалось запустить «Motor»", error.message);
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
  throw new Error("Порты 8787–8806 заняты. Закрой другие экземпляры «Motor».");
}
async function start() {
  try { preferences = JSON.parse(fs.readFileSync(prefPath(), "utf8")); } catch {}
  await openServer();
  camera = new CameraService(nativePath());
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  window = new BrowserWindow({
    width: 1440, height: 980, minWidth: 1000, minHeight: 740,
    title: "Motor", backgroundColor: "#151713", autoHideMenuBar: true,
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
    if (url === "https://github.com/zaklex0/motor-camera/releases") shell.openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => { if (!url.startsWith(server.url + "/")) event.preventDefault(); });
  handle("app:info", () => ({ version: app.getVersion(), packaged: app.isPackaged, networks: getNetworks(),
    subnet: networkInfo(server.host).cidr, host: server.host, nativeAvailable: fs.existsSync(path.join(nativePath(), "x64", "kadr-camera.dll")) }));
  handle("app:network", async address => {
    if (recording) throw new Error("Сначала останови запись");
    if (!getNetworks().some(item => item.address === address)) throw new Error("Сеть недоступна");
    await camera.stop();
    await stopRecording();
    preferences.host = address;
    fs.writeFileSync(prefPath(), JSON.stringify(preferences));
    await server.close(); await openServer();
    setImmediate(() => window.loadURL(server.url));
    return true;
  });
  handle("camera:start", async format => { await camera.start(format.width, format.height, format.fps); return true; });
  handle("camera:frame", data => camera.frame(data));
  handle("camera:stop", async () => { await camera.stop(); return true; });
  handle("record:start", async extension => {
    if (recording) throw new Error("Запись уже идёт");
    if (!["webm", "mp4"].includes(extension)) throw new Error("Недопустимый формат записи");
    const result = await dialog.showSaveDialog(window, {
      title: "Сохранить запись",
      defaultPath: path.join(app.getPath("videos"), "Motor-" + new Date().toISOString().replaceAll(":", "-") + "." + extension),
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
  app.setAppUserModelId("studio.kadr.camera");
  updates = createUpdateService({ updater: autoUpdater, packaged: app.isPackaged,
    onStatus: data => { if (!window.isDestroyed()) window.webContents.send("update:status", data); },
    notify: version => {
      if (!Notification.isSupported()) return;
      const notification = new Notification({ title: "Доступно обновление «Motor»",
        body: "Вышла версия " + version + ". Открой приложение, чтобы загрузить обновление.",
        icon: path.join(__dirname, "build", "icon.png") });
      notification.on("click", () => {
        if (window.isDestroyed()) return;
        if (window.isMinimized()) window.restore();
        window.show(); window.focus();
      });
      notification.show();
    }
  });
  handle("update:status", () => updates.getStatus());
  handle("update:check", () => updates.check());
  handle("update:download", () => updates.download());
  handle("update:install", () => {
    if (recording) throw new Error("Сначала останови запись");
    if (camera.process) throw new Error("Сначала останови камеру Windows");
    updates.install();
  });
  window.on("close", event => {
    if (recording) {
      event.preventDefault();
      dialog.showMessageBox(window, { message: "Останови запись перед закрытием приложения." });
    }
  });
  window.on("closed", async () => { await camera.stop(); app.quit(); });
  await window.loadURL(server.url);
  updates.start();
}
async function stopRecording() {
  await Promise.allSettled([...recordings]);
  if (recording) { const file = recording; recording = null; await file.close(); }
  return true;
}
app.on("before-quit", () => { updates?.stop(); camera?.stop(); server?.close(); });
