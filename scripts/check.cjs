const { spawnSync } = require("node:child_process");
const files = ["scripts/build-icons.cjs", "update-service.cjs", "main.cjs", "preload.cjs", "camera-service.cjs", "server.cjs", "network.cjs", "link.js", "output.js", "phone.js", "studio.js"];
for (const file of files) {
  const result = spawnSync(process.execPath, ["--check", file], { stdio: "inherit", windowsHide: true });
  if (result.status !== 0) process.exit(1);
}
console.log("JavaScript syntax checked");
