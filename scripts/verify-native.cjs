const fs = require("node:fs");
for (const file of ["native/bin/x64/kadr-camera.dll", "native/bin/Win32/kadr-camera.dll", "native/bin/x64/kadr-bridge.exe"]) {
  if (!fs.existsSync(file)) {
    console.error("Отсутствует " + file + ". Сначала выполни npm run native.");
    process.exit(1);
  }
}
