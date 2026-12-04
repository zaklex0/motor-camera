const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const root = path.join(__dirname, "..");
  const svg = fs.readFileSync(path.join(root, "build/icon.svg"), "utf8");
  const window = new BrowserWindow({ width: 512, height: 512, useContentSize: true, frame: false, show: false, transparent: true,
    backgroundColor: "#00000000", webPreferences: { sandbox: true, contextIsolation: true } });
  await window.loadURL("data:text/html;charset=utf-8," + encodeURIComponent('<style>html,body{margin:0;width:512px;height:512px;overflow:hidden;background:transparent}</style>' + svg));
  // Allow the hidden window to submit its first composited frame.
  await new Promise(resolve => setTimeout(resolve, 300));
  const rendered = await window.webContents.capturePage();
  if (rendered.getSize().width !== rendered.getSize().height) throw new Error("Icon render must be square");
  const icon = rendered.resize({ width: 512, height: 512, quality: "best" });
  fs.writeFileSync(path.join(root, "build/icon.png"), icon.toPNG());
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const frames = sizes.map(size => icon.resize({ width: size, height: size, quality: "best" }).toPNG());
  const header = Buffer.alloc(6 + sizes.length * 16);
  header.writeUInt16LE(1, 2); header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  sizes.forEach((size, i) => {
    const entry = 6 + i * 16;
    header[entry] = header[entry + 1] = size === 256 ? 0 : size;
    header.writeUInt16LE(1, entry + 4); header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(frames[i].length, entry + 8); header.writeUInt32LE(offset, entry + 12);
    offset += frames[i].length;
  });
  fs.writeFileSync(path.join(root, "build/icon.ico"), Buffer.concat([header, ...frames]));
  console.log("Built Motor PNG and Windows ICO (16–256 px)");
  window.destroy(); app.quit();
}).catch(error => { console.error(error); app.exit(1); });
