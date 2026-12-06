"use strict";
const MotorEffects = (() => {
  const ranges = { zoom: [100, 400, 100], panX: [-100, 100, 0], panY: [-100, 100, 0], temperature: [2500, 10000, 6500], tint: [-100, 100, 0], brightness: [-40, 40, 0], hue: [-180, 180, 0], saturation: [-100, 100, 0], vibrance: [-100, 100, 0], contrast: [-100, 100, 0], gamma: [0.3, 3, 1], sharpness: [0, 100, 0], blur: [0, 100, 45], spotlight: [0, 100, 40], retouch: [0, 100, 30], effectStrength: [0, 100, 40] };
  const adjustments = ["brightness", "hue", "saturation", "vibrance", "contrast", "gamma", "sharpness", "spotlight", "retouch"];
  function defaults() {
    return { ...Object.fromEntries(Object.entries(ranges).map(([k, v]) => [k, v[2]])), enabled: Object.fromEntries(adjustments.map(k => [k, false])), whiteBalance: "auto", rotation: 0, mirror: false, background: "none", filter: "none", effect: "none" };
  }
  function normalize(input) {
    const result = defaults(), source = input && typeof input === "object" ? input : {};
    for (const [k, [min, max]] of Object.entries(ranges)) if (typeof source[k] === "number" && Number.isFinite(source[k])) result[k] = Math.max(min, Math.min(max, source[k]));
    for (const k of adjustments) result.enabled[k] = source.enabled?.[k] === true;
    for (const [k, values] of Object.entries({ whiteBalance: ["auto", "manual"], background: ["none", "portrait", "privacy", "image", "green"], filter: ["none", "warm", "cool", "mono", "cinema"], effect: ["none", "vignette", "soft", "grain"] })) if (values.includes(source[k])) result[k] = source[k];
    result.rotation = [0, 90, 180, 270].includes(source.rotation) ? source.rotation : 0;
    result.mirror = source.mirror === true;
    return result;
  }
  return { ranges, adjustments, defaults, normalize };
})();
if (typeof module !== "undefined") module.exports = MotorEffects;
