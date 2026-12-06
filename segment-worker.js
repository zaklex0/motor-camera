"use strict";
let segmenter, initializing;
async function initialize() {
  if (segmenter) return;
  if (!initializing) initializing = (async () => {
    const { FilesetResolver, ImageSegmenter } = await import("./vendor/vision/vision_bundle.mjs");
    const vision = await FilesetResolver.forVisionTasks(new URL("./vendor/vision/wasm", self.location.href).href, true);
    segmenter = await ImageSegmenter.createFromOptions(vision, {
      baseOptions: { modelAssetPath: new URL("./vendor/models/selfie_segmenter.tflite", self.location.href).href, delegate: "CPU" },
      runningMode: "VIDEO", outputCategoryMask: false, outputConfidenceMasks: true
    });
  })();
  return initializing;
}
self.onmessage = async ({ data }) => {
  try {
    await initialize();
    if (data.type === "init") { self.postMessage({ type: "ready" }); return; }
    const started = performance.now();
    segmenter.segmentForVideo(data.bitmap, data.timestamp, result => {
      const masks = result.confidenceMasks;
      if (!masks?.length) throw new Error("Модель не вернула маску человека");
      const mask = masks[masks.length > 1 ? 1 : 0], values = mask.getAsFloat32Array();
      const bytes = new Uint8Array(values.length);
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.round(Math.max(0, Math.min(1, values[i])) * 255);
      self.postMessage({ type: "mask", width: mask.width, height: mask.height, bytes, timestamp: data.timestamp, duration: performance.now() - started }, [bytes.buffer]);
    });
  } catch (error) { self.postMessage({ type: "error", message: error.message }); }
  finally { data.bitmap?.close(); }
};
