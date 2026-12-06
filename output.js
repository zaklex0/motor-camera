class OutputPipeline {
  constructor(video, canvas) {
    this.video = video;
    this.canvas = canvas;
    this.context = canvas.getContext("2d", { alpha: false, desynchronized: true });
    this.height = 1080;
    this.fps = 60;
    this.fit = "contain";
    this.mirror = false;
    this.brightness = 0;
    this.effects = MotorEffects.defaults();
    this.onEffectStatus = () => {};
    this.listeners = new Set();
    this.running = false;
    this.lastDraw = 0;
    this.configure(1080, 60);
  }
  configure(height, fps) {
    this.height = height; this.fps = fps;
    this.canvas.width = height * 16 / 9;
    this.canvas.height = height;
    this.draw();
  }
  draw() {
    const { context: ctx, canvas, video } = this;
    ctx.save();
    ctx.fillStyle = "#000"; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    if (video.readyState >= 2 && video.videoWidth) {
      const e = this.effects;
      const processed = e.whiteBalance === "manual" || e.rotation || e.zoom !== 100 || e.panX || e.panY || e.background !== "none" || e.filter !== "none" || e.effect !== "none" || Object.values(e.enabled).some(Boolean);
      if (processed) {
        if (this.processingError) { ctx.restore(); return; }
        try {
          this.renderer ||= new EffectsRenderer(text => this.onEffectStatus(text));
          const image = this.renderer.draw(video, canvas.width, canvas.height, this.fit, { ...e, mirror: this.mirror });
          if (image) ctx.drawImage(image, 0, 0);
        } catch (error) { this.processingError = error.message; this.onEffectStatus("Обработка изображения недоступна: " + error.message); }
        ctx.restore(); return;
      }
      const ratio = this.fit === "cover"
        ? Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight)
        : Math.min(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
      const width = video.videoWidth * ratio, height = video.videoHeight * ratio;
      ctx.filter = `brightness(${1 + this.brightness / 100})`;
      if (this.mirror) { ctx.translate(canvas.width, 0); ctx.scale(-1, 1); }
      ctx.drawImage(video, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
    }
    ctx.restore();
  }
  start() {
    if (this.running) return;
    this.running = true;
    this.lastDraw = 0;
    const frame = timestamp => {
      if (!this.running) return;
      if (timestamp - this.lastDraw >= 1000 / this.fps - 2) {
        this.lastDraw = timestamp;
        this.draw();
        for (const listener of this.listeners) listener();
      }
      this.callback = this.video.requestVideoFrameCallback ? this.video.requestVideoFrameCallback(frame) : requestAnimationFrame(frame);
    };
    frame(performance.now());
  }
  stop() {
    this.running = false;
    this.renderer?.resetSegmentation();
    if (this.video.cancelVideoFrameCallback) this.video.cancelVideoFrameCallback(this.callback);
    else cancelAnimationFrame(this.callback);
    this.context.fillStyle = "#000";
    this.context.fillRect(0, 0, this.canvas.width, this.canvas.height);
  }
  stream() { return this.canvas.captureStream(this.fps); }
  pixels() {
    const data = this.context.getImageData(0, 0, this.canvas.width, this.canvas.height).data;
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
}
