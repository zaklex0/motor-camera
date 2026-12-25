const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
class CameraService {
  constructor(directory) { this.directory = directory; this.process = null; this.waiter = null; }
  async start(width, height, fps) {
    await this.stop();
    if (![720, 1080, 2160].includes(height) || width !== height * 16 / 9 || ![30, 60].includes(fps)) {
      throw new Error("Недопустимый формат камеры");
    }
    const exe = path.join(this.directory, "x64", "kadr-bridge.exe");
    const dll = path.join(this.directory, "x64", "kadr-camera.dll");
    if (!fs.existsSync(exe) || !fs.existsSync(dll)) throw new Error("Модуль камеры отсутствует. Установи полную сборку «Motor».");
    this.frameSize = width * height * 4;
    const child = spawn(exe, [dll, String(width), String(height), String(fps)], { windowsHide: true });
    this.process = child;
    this.error = "";
    child.stderr.on("data", data => { if (this.process === child) this.error = (this.error + data).slice(-2000); });
    const failCurrent = error => { if (this.process === child) this.fail(error); };
    child.stdin.on("error", failCurrent);
    child.on("error", failCurrent);
    child.on("exit", code => {
      if (this.process === child) { this.process = null; this.fail(new Error(this.error || "Камера остановлена, код " + code)); }
    });
    let text = "";
    child.stdout.on("data", data => {
      text += data.toString();
      const lines = text.split("\n"); text = lines.pop();
      for (const line of lines) {
        if (this.process === child && ["READY", "FRAME"].includes(line.trim()) && this.waiter) {
          clearTimeout(this.waiter.timer); this.waiter.resolve(); this.waiter = null;
        }
      }
    });
    try { await this.wait(); }
    catch (error) {
      if (this.process === child) await this.stop();
      throw error;
    }
  }
  wait() {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.fail(new Error("Камера не отвечает")); this.stop(); }, 6000);
      this.waiter = { resolve, reject, timer };
    });
  }
  async frame(data) {
    if (!this.process || this.waiter) return false;
    if (!(data instanceof Uint8Array) || data.byteLength !== this.frameSize) throw new Error("Неверный размер кадра");
    const promise = this.wait();
    this.process.stdin.write(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
    await promise;
    return true;
  }
  fail(error) {
    if (this.waiter) { clearTimeout(this.waiter.timer); this.waiter.reject(error); this.waiter = null; }
  }
  stop() {
    if (this.stopping) return this.stopping;
    const child = this.process; this.process = null;
    this.fail(new Error("Камера остановлена"));
    if (!child) return Promise.resolve();
    // EOF gives the bridge time to mark its shared buffer inactive for OBS.
    this.stopping = new Promise(resolve => {
      const deadline = setTimeout(() => child.kill(), 1000);
      child.once("close", () => { clearTimeout(deadline); resolve(); });
      child.stdin.end();
    }).finally(() => { this.stopping = null; });
    return this.stopping;
  }
}
module.exports = { CameraService };
