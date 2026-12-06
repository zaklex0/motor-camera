const { spawnSync } = require("node:child_process");
const files = ["effects-state.js", "effects-renderer.js", "effects-ui.js", "segment-worker.js", "scripts/build-icons.cjs", "update-service.cjs", "main.cjs", "preload.cjs", "camera-service.cjs", "server.cjs", "network.cjs", "link.js", "output.js", "phone.js", "studio.js"];
for (const file of files) {
  const result = spawnSync(process.execPath, ["--check", file], { stdio: "inherit", windowsHide: true });
  if (result.status !== 0) process.exit(1);
}
console.log("JavaScript syntax checked");

const fs = require("node:fs"), crypto = require("node:crypto");
const assets = JSON.parse(fs.readFileSync("vendor/ASSETS.json", "utf8"));
for (const [file, hash] of Object.entries(assets.sha256)) {
  if (crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex") !== hash) throw new Error("Asset checksum mismatch: " + file);
}
console.log("Local processing assets verified");
