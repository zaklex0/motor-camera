"use strict";
const status = document.getElementById("status");
const startButton = document.getElementById("start");
const stopButton = document.getElementById("stop");
const preview = document.getElementById("preview");
let stream, peer, candidates = [], wakeLock, busy = false, sender;
let encodingWarning = "", captureWarning = "", previousEncoding;
let desired = { camera: "rear", height: 1080, fps: 60, bitrate: 10000, focus: "auto", position: 50 };
let link;
const token = location.hash.slice(1) || sessionStorage.getItem("kadr-token");
if (token) sessionStorage.setItem("kadr-token", token);
history.replaceState(null, "", location.pathname);
function show(message) { status.textContent = message; }
function report() {
  const track = stream?.getVideoTracks()[0];
  if (!track) return;
  const settings = track.getSettings();
  const caps = track.getCapabilities?.() || {};
  const modes = caps.focusMode || [];
  link.send({ type: "status", settings, warning: [captureWarning, encodingWarning].filter(Boolean).join(" "),
    focus: { auto: modes.includes("continuous"), manual: modes.includes("manual") && !!caps.focusDistance, distance: caps.focusDistance } });
  document.getElementById("settings").textContent = `Захват камеры: ${settings.width} × ${settings.height}, ${Math.round(settings.frameRate || 0)} кадр/с`;
}
async function configureEncoding() {
  if (!sender || !peer || peer.signalingState === "closed") return;
  const maxBitrate = desired.bitrate * 1000;
  encodingWarning = "";
  const parameters = sender.getParameters();
  if (!parameters.encodings?.length) {
    encodingWarning = "Браузер ещё не предоставил параметры кодирования.";
    return;
  }
  for (const encoding of parameters.encodings) {
    encoding.maxBitrate = maxBitrate;
    encoding.maxFramerate = desired.fps;
    encoding.scaleResolutionDownBy = 1;
  }
  try { await sender.setParameters(parameters); }
  catch (error) {
    // Apply the bitrate independently if this browser rejects another parameter.
    const bitrateOnly = sender.getParameters();
    for (const encoding of bitrateOnly.encodings || []) encoding.maxBitrate = maxBitrate;
    try { await sender.setParameters(bitrateOnly); }
    catch (bitrateError) { encodingWarning = "Браузер не применил лимит битрейта: " + bitrateError.message; return; }
    encodingWarning = "Браузер применил только лимит битрейта. " + error.message;
  }
  const resolutionPreference = sender.getParameters();
  resolutionPreference.degradationPreference = "maintain-resolution";
  try { await sender.setParameters(resolutionPreference); }
  catch { encodingWarning += " Приоритет сохранения разрешения недоступен."; }
}
setInterval(async () => {
  const pc = peer;
  if (!pc || pc.connectionState !== "connected") return;
  try {
    const stats = await pc.getStats();
    if (peer !== pc) return;
    for (const value of stats.values()) {
      if (value.type !== "outbound-rtp" || value.kind !== "video") continue;
      const elapsed = previousEncoding ? (value.timestamp - previousEncoding.timestamp) / 1000 : 0;
      const bitrate = elapsed > 0 ? (value.bytesSent - previousEncoding.bytesSent) * 8 / elapsed : undefined;
      const codec = stats.get(value.codecId);
      const encoding = { width: value.frameWidth, height: value.frameHeight, fps: value.framesPerSecond,
        bitrate, targetBitrate: value.targetBitrate, codec: codec?.mimeType, limitation: value.qualityLimitationReason };
      link.send({ type: "status", encoding });
      document.getElementById("encoding").textContent = `Передача: ${encoding.width || "—"} × ${encoding.height || "—"}, ${encoding.codec || "—"}, ${bitrate === undefined ? "—" : (bitrate / 1000000).toFixed(1)} Мбит/с`;
      previousEncoding = value;
    }
  } catch (error) {
    document.getElementById("encoding").textContent = "Статистика передачи недоступна: " + error.message;
  }
}, 2000);
async function offer() {
  if (!stream) return;
  peer?.close();
  candidates = [];
  previousEncoding = undefined;
  const pc = makePeer(link, () => {}, state => {
    show(state === "connected" ? "Видео передаётся на ПК" : "Состояние видео: " + state);
  });
  peer = pc;
  const track = stream.getVideoTracks()[0];
  if ("contentHint" in track) track.contentHint = "detail";
  sender = pc.addTrack(track, stream);
  const transceiver = pc.getTransceivers().find(item => item.sender === sender);
  const codecs = RTCRtpSender.getCapabilities?.("video")?.codecs || [];
  const h264 = codecs.filter(codec => codec.mimeType.toLowerCase() === "video/h264");
  if (h264.length && transceiver?.setCodecPreferences) {
    try { transceiver.setCodecPreferences([...h264, ...codecs.filter(codec => codec.mimeType.toLowerCase() !== "video/h264")]); }
    catch (error) { encodingWarning = "Браузер использует свой порядок кодеков: " + error.message; }
  }
  await pc.setLocalDescription(await pc.createOffer());
  await configureEncoding();
  link.send({ type: "offer", description: pc.localDescription.toJSON() });
  report();
}
async function acquire() {
  if (!isSecureContext || !navigator.mediaDevices) throw new Error("Safari нужен доверенный HTTPS. Установи профиль и включи доверие сертификату на iPhone.");
  stream?.getTracks().forEach(track => track.stop());
  captureWarning = "";
  const constraints = {
      facingMode: { ideal: desired.camera === "front" ? "user" : "environment" },
      width: { exact: Math.round(desired.height * 16 / 9) },
      height: { exact: desired.height },
      aspectRatio: { ideal: 16 / 9 },
      frameRate: { ideal: desired.fps, max: desired.fps }
  };
  let media;
  try { media = await navigator.mediaDevices.getUserMedia({ audio: false, video: constraints }); }
  catch (error) {
    if (error.name !== "OverconstrainedError") throw error;
    constraints.width = { ideal: Math.round(desired.height * 16 / 9) };
    constraints.height = { ideal: desired.height };
    media = await navigator.mediaDevices.getUserMedia({ audio: false, video: constraints });
    captureWarning = "Запрошенное разрешение недоступно. Браузер выбрал ближайший режим камеры.";
  }
  stream = media;
  preview.srcObject = media;
  await preview.play();
  await offer();
}
async function applyFocus() {
  const track = stream?.getVideoTracks()[0];
  if (!track) return;
  const caps = track.getCapabilities?.() || {};
  const mode = desired.focus === "auto" ? "continuous" : "manual";
  if (!caps.focusMode?.includes(mode)) throw new Error("Safari не предоставляет выбранный режим фокуса.");
  const focus = { focusMode: mode };
  if (mode === "manual") {
    if (!caps.focusDistance) throw new Error("Ручной фокус недоступен в этом браузере.");
    focus.focusDistance = caps.focusDistance.min + (caps.focusDistance.max - caps.focusDistance.min) * desired.position / 100;
  }
  await track.applyConstraints({ advanced: [focus] });
  report();
}
async function receive(message) {
  if (message.type === "settings") {
    const previous = desired;
    desired = { ...message.settings, bitrate: Number.isInteger(message.settings.bitrate) && message.settings.bitrate >= 500 && message.settings.bitrate <= 100000 ? message.settings.bitrate : 10000 };
    if (!stream) return;
    if (busy) return;
    busy = true;
    try {
      if (previous.camera !== desired.camera || previous.height !== desired.height || previous.fps !== desired.fps) await acquire();
      else {
        if (previous.bitrate !== desired.bitrate) { await configureEncoding(); report(); }
        if (previous.focus !== desired.focus || previous.position !== desired.position) await applyFocus();
      }
    } catch (error) {
      if (!stream?.getVideoTracks().some(track => track.readyState === "live")) {
        stop();
      }
      throw error;
    } finally { busy = false; }
  } else if (message.type === "answer" && peer) {
    await peer.setRemoteDescription(message.description);
    for (const candidate of candidates) await peer.addIceCandidate(candidate);
    candidates = [];
    await configureEncoding();
    report();
  } else if (message.type === "candidate" && peer) {
    if (peer.remoteDescription) await peer.addIceCandidate(message.candidate);
    else candidates.push(message.candidate);
  } else if (message.type === "peer-joined" && stream) {
    await offer();
  } else if (message.type === "peer-left") {
    peer?.close();
    show("ПК отключён. Открой «Motor» на компьютере.");
  } else if (message.type === "stop") stop();
}
function stop() {
  peer?.close(); peer = null;
  sender = null; previousEncoding = undefined;
  stream?.getTracks().forEach(track => track.stop()); stream = null;
  preview.srcObject = null;
  wakeLock?.release().catch(() => {});
  startButton.disabled = false; stopButton.disabled = true;
  link.send({ type: "stop" });
  show("Камера остановлена");
}
if (!token) show("Отсканируй QR-код из окна «Motor» на ПК.");
else {
  link = new CameraLink("phone", token, async message => {
    try { await receive(message); }
    catch (error) { show(error.message); link.send({ type: "status", error: error.message }); }
    if (message.type === "ready") {
      startButton.disabled = false;
      if (stream && message.other) await offer();
    }
  }, show);
}
startButton.onclick = async () => {
  startButton.disabled = true;
  try {
    await acquire();
    stopButton.disabled = false;
    wakeLock = await navigator.wakeLock?.request("screen").catch(() => null);
  } catch (error) {
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
    peer?.close(); peer = null;
    preview.srcObject = null;
    show(error.name + " — " + error.message);
    startButton.disabled = false;
  }
};
stopButton.onclick = stop;
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState === "visible" && stream) {
    wakeLock = await navigator.wakeLock?.request("screen").catch(() => null);
  }
});
