"use strict";
const status = document.getElementById("status");
const startButton = document.getElementById("start");
const stopButton = document.getElementById("stop");
const preview = document.getElementById("preview");
let stream, peer, candidates = [], wakeLock, busy = false;
let desired = { camera: "rear", height: 1080, fps: 60, focus: "auto", position: 50 };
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
  link.send({ type: "status", settings, focus: { auto: modes.includes("continuous"), manual: modes.includes("manual") && !!caps.focusDistance, distance: caps.focusDistance } });
  document.getElementById("settings").textContent = `Захват камеры: ${settings.width} × ${settings.height}, ${Math.round(settings.frameRate || 0)} кадр/с`;
}
async function offer() {
  if (!stream) return;
  peer?.close();
  candidates = [];
  const pc = makePeer(link, () => {}, state => {
    show(state === "connected" ? "Видео передаётся на ПК" : "Состояние видео: " + state);
  });
  peer = pc;
  const sender = pc.addTrack(stream.getVideoTracks()[0], stream);
  await pc.setLocalDescription(await pc.createOffer());
  const params = sender.getParameters();
  if (params.encodings?.length) {
    params.encodings[0].maxBitrate = desired.height === 2160 ? 50000000 : 20000000;
    params.encodings[0].maxFramerate = desired.fps;
    params.degradationPreference = "maintain-resolution";
    await sender.setParameters(params).catch(() => {});
  }
  link.send({ type: "offer", description: pc.localDescription.toJSON() });
  report();
}
async function acquire() {
  if (!isSecureContext || !navigator.mediaDevices) throw new Error("Safari нужен доверенный HTTPS. Установи профиль и включи доверие сертификату на iPhone.");
  stream?.getTracks().forEach(track => track.stop());
  const media = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      facingMode: { ideal: desired.camera === "front" ? "user" : "environment" },
      width: { ideal: Math.round(desired.height * 16 / 9) },
      height: { ideal: desired.height },
      aspectRatio: { ideal: 16 / 9 },
      frameRate: { ideal: desired.fps, max: desired.fps }
    }
  });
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
    desired = message.settings;
    if (!stream) return;
    if (busy) return;
    busy = true;
    try {
      if (previous.camera !== desired.camera || previous.height !== desired.height || previous.fps !== desired.fps) await acquire();
      else if (previous.focus !== desired.focus || previous.position !== desired.position) await applyFocus();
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
  } else if (message.type === "candidate" && peer) {
    if (peer.remoteDescription) await peer.addIceCandidate(message.candidate);
    else candidates.push(message.candidate);
  } else if (message.type === "peer-joined" && stream) {
    await offer();
  } else if (message.type === "peer-left") {
    peer?.close();
    show("ПК отключён. Открой «Кадр» на компьютере.");
  } else if (message.type === "stop") stop();
}
function stop() {
  peer?.close(); peer = null;
  stream?.getTracks().forEach(track => track.stop()); stream = null;
  preview.srcObject = null;
  wakeLock?.release().catch(() => {});
  startButton.disabled = false; stopButton.disabled = true;
  link.send({ type: "stop" });
  show("Камера остановлена");
}
if (!token) show("Отсканируй QR-код из окна «Кадра» на ПК.");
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
