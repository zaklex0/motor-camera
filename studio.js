"use strict";
const $ = id => document.getElementById(id);
const feed = $("feed");
let bitrateKbps = 10000;
let virtualWanted = true;
try {
  const saved = JSON.parse(localStorage.getItem("kadr-settings") || "{}");
  virtualWanted = saved.virtualCamera !== false;
  if (Number.isInteger(saved.bitrate) && saved.bitrate >= 500 && saved.bitrate <= 100000) bitrateKbps = saved.bitrate;
  else saved.resolution = "1080";
  for (const id of ["camera", "resolution", "fps", "fit"]) {
    if ([...$(id).options].some(option => option.value === saved[id])) $(id).value = saved[id];
  }
} catch {}
$("bitrate").value = String(bitrateKbps);
$("bitrate-note").textContent = `Лимит передачи ${bitrateKbps / 1000} Мбит/с. Фактический битрейт показан ниже.`;
function saveSettings() {
  const saved = {};
  for (const id of ["camera", "resolution", "fps", "fit"]) saved[id] = $(id).value;
  saved.bitrate = bitrateKbps;
  saved.virtualCamera = virtualWanted;
  localStorage.setItem("kadr-settings", JSON.stringify(saved));
}
const output = new OutputPipeline(feed, $("output-canvas"));
let link, peer, candidates = [], connected = false, focusCaps = {}, previousStats;
let recorder, chunks = [], outputStream, writeQueue = Promise.resolve(), virtualActive = false, frameBusy = false;
let nativeReady = false, recordStarting = false;
let virtualTransition, virtualFormat, virtualError = "";
let deliveredFrames = 0;
setInterval(() => {
  if (virtualActive) $("virtual-status").textContent = "Motor Camera · " + deliveredFrames + " кадр/с";
  deliveredFrames = 0;
}, 1000);
const captureControls = ["camera", "resolution", "fps", "fit", "reset"];
function lockFormat(value) {
  for (const id of captureControls) $(id).disabled = value;
}
function configureOutput() {
  output.configure(Number($("resolution").value), Number($("fps").value));
  output.fit = $("fit").value;
  $("output-format").textContent = `Выход ${output.canvas.width} × ${output.canvas.height} / ${output.fps} кадр/с`;
  void reconcileVirtual();
}
function refreshVirtualControls() {
  $("virtual-camera").disabled = !nativeReady || !!virtualTransition;
  $("virtual-camera").textContent = virtualWanted ? "Выключить камеру Windows" : "Включить камеру Windows";
  if (!nativeReady) {
    $("virtual-status").textContent = "Модуль камеры доступен в полной сборке Windows.";
  } else if (virtualError) {
    $("virtual-status").textContent = virtualError;
    $("virtual-camera").textContent = "Повторить запуск камеры Windows";
  } else if (virtualTransition) {
    $("virtual-status").textContent = "Переключение камеры Windows…";
  } else if (virtualActive) {
    $("virtual-status").textContent = "В Meet или OBS выбери Motor Camera.";
  } else {
    $("virtual-status").textContent = virtualWanted
      ? "Motor Camera появится с чёрным кадром до подключения iPhone."
      : "Вывод видео в камеру Windows выключен.";
  }
}
function reconcileVirtual() {
  if (virtualTransition) return virtualTransition;
  const shouldRun = () => connected && nativeReady && virtualWanted && !virtualError;
  const formatKey = () => output.canvas.height + "/" + output.fps;
  const needsRestart = () => virtualActive && virtualFormat !== formatKey();
  if (virtualActive === shouldRun() && !needsRestart()) { refreshVirtualControls(); return; }
  virtualTransition = Promise.resolve().then(async () => {
    while (virtualActive !== shouldRun() || needsRestart()) {
      if (!virtualActive) {
        lockFormat(true);
        virtualFormat = formatKey();
        await window.kadr.cameraStart({ width: output.canvas.width, height: output.canvas.height, fps: output.fps });
        virtualActive = true;
      } else {
        virtualActive = false;
        await window.kadr.cameraStop();
      }
    }
  }).catch(error => {
    virtualActive = false;
    virtualError = error.message;
  }).finally(() => {
    virtualTransition = null;
    lockFormat(recorder?.state === "recording" || recordStarting);
    refreshVirtualControls();
  });
  refreshVirtualControls();
  return virtualTransition;
}
output.listeners.add(async () => {
  if (!virtualActive || virtualTransition || frameBusy) return;
  frameBusy = true;
  try { if (await window.kadr.cameraFrame(output.pixels())) deliveredFrames++; }
  catch (error) {
    if (!virtualTransition && virtualActive) {
      virtualError = error.message;
      await reconcileVirtual();
    }
  } finally { frameBusy = false; }
});
function message(text) { $("announcement").textContent = text; $("device-status").textContent = text; }
function settings() {
  return { camera: $("camera").value, height: Number($("resolution").value), fps: Number($("fps").value),
    bitrate: bitrateKbps, focus: $("focus-manual").checked ? "manual" : "auto", position: Number($("focus-position").value) };
}
function sendSettings() { link?.send({ type: "settings", settings: settings() }); }
function setConnected(value) {
  if (value && !connected) virtualError = "";
  connected = value;
  feed.hidden = !value; $("sample").hidden = !value; $("no-camera").hidden = value;
  $("output-canvas").hidden = !value;
  if (value) output.start();
  else output.stop();
  $("source-dot").classList.toggle("off", !value);
  $("source-status").textContent = value ? "Видео с iPhone" : "Ожидание iPhone";
  $("connection").textContent = value ? "Отключить" : "Подключить";
  $("record").disabled = !value;
  void reconcileVirtual();
  $("focus-manual").disabled = !value || !focusCaps.manual;
  $("focus-auto").disabled = !value || !focusCaps.auto;
  $("focus-position").disabled = !value || !focusCaps.manual;
  if (!value) {
    $("monitor-format").textContent = "Нет сигнала"; previousStats = undefined;
    for (const id of ["signal-size", "signal-fps", "signal-delay", "signal-loss"]) $(id).textContent = "—";
    if (recorder?.state === "recording") recorder.stop();
  }
}
function closePeer() { peer?.close(); peer = null; candidates = []; feed.srcObject = null; setConnected(false); }
async function receive(data) {
  if (data.type === "ready" || data.type === "peer-joined") sendSettings();
  else if (data.type === "offer") {
    closePeer();
    const pc = makePeer(link, event => {
      feed.srcObject = event.streams[0] || new MediaStream([event.track]);
      feed.play().catch(error => message(error.message));
      setConnected(true);
    }, state => {
      if (pc !== peer) return;
      if (["failed", "closed", "disconnected"].includes(state)) setConnected(false);
      if (state === "connected" && feed.srcObject) setConnected(true);
      message(state === "connected" ? "Локальное соединение установлено" : "Видео: " + state);
    });
    peer = pc;
    await pc.setRemoteDescription(data.description);
    for (const candidate of candidates) await pc.addIceCandidate(candidate);
    candidates = [];
    await pc.setLocalDescription(await pc.createAnswer());
    link.send({ type: "answer", description: pc.localDescription.toJSON() });
  } else if (data.type === "candidate") {
    if (peer?.remoteDescription) await peer.addIceCandidate(data.candidate);
    else candidates.push(data.candidate);
  } else if (data.type === "status") {
    if (data.error) message(data.error);
    if (data.warning !== undefined) $("encoding-warning").textContent = data.warning;
    if (data.encoding) {
      const e = data.encoding;
      const bitrate = Number.isFinite(e.bitrate) ? (e.bitrate / 1000000).toFixed(1) + " Мбит/с" : "битрейт измеряется";
      const reason = { bandwidth: "ограничение сети", cpu: "ограничение кодировщика", other: "ограничение браузера" }[e.limitation];
      $("encoding-status").textContent = `Передача ${e.codec || "кодек определяется"} · ${bitrate}${reason ? " · " + reason : ""}`;
    }
    if (data.settings) {
      const s = data.settings;
      $("sample").textContent = `Захват iPhone · ${s.width} × ${s.height} · ${Math.round(s.frameRate || 0)} кадр/с`;
      focusCaps = data.focus || {};
      $("focus-manual").disabled = !focusCaps.manual; $("focus-auto").disabled = !focusCaps.auto;
      $("focus-position").disabled = !focusCaps.manual;
      $("focus-label").title = focusCaps.manual ? "Управление объективом" : "Ручной фокус недоступен в этом браузере";
      $("focus-note").textContent = focusCaps.manual ? "Управление объективом доступно." : "Ручной фокус недоступен в этом браузере. Работает фокусировка телефона.";
    }
  } else if (["stop", "peer-left"].includes(data.type)) closePeer();
}
setInterval(async () => {
  const pc = peer;
  if (!pc || !connected) return;
  try {
    const report = await pc.getStats();
    if (pc !== peer) return;
    for (const s of report.values()) {
      if (s.type !== "inbound-rtp" || s.kind !== "video") continue;
      if (s.frameWidth) {
        $("signal-size").textContent = `${s.frameWidth} × ${s.frameHeight}`;
        $("monitor-format").textContent = `Вход ${s.frameHeight}p / ${Math.round(s.framesPerSecond || 0)} кадр/с`;
        const sourceLong = Math.max(s.frameWidth, s.frameHeight);
        const sourceShort = Math.min(s.frameWidth, s.frameHeight);
        $("quality-status").textContent = sourceLong < output.canvas.width || sourceShort < output.canvas.height
          ? `Вход ${s.frameWidth} × ${s.frameHeight} меньше выхода. Изображение увеличивается.`
          : `Вход ${s.frameWidth} × ${s.frameHeight}. Разрешения достаточно для выбранного выхода.`;
      }
      const elapsed = previousStats ? (s.timestamp - previousStats.timestamp) / 1000 : 0;
      const frames = previousStats ? s.framesDecoded - previousStats.framesDecoded : 0;
      const fps = s.framesPerSecond ?? (elapsed > 0 ? frames / elapsed : undefined);
      $("signal-fps").textContent = fps === undefined ? "—" : fps.toFixed(1) + " кадр/с";
      const count = previousStats ? s.jitterBufferEmittedCount - previousStats.jitterBufferEmittedCount : 0;
      $("signal-delay").textContent = count > 0 ? ((s.jitterBufferDelay - previousStats.jitterBufferDelay) * 1000 / count).toFixed(1) + " мс" : "—";
      const dropped = previousStats ? s.framesDropped - previousStats.framesDropped : 0;
      $("signal-loss").textContent = previousStats && frames + dropped > 0 ? (100 * dropped / (frames + dropped)).toFixed(1) + " %" : "—";
      previousStats = s;
    }
  } catch (error) { message(error.message); }
}, 1000);
for (const id of ["camera", "resolution", "fps", "focus-auto", "focus-manual", "fit"]) $(id).onchange = () => {
  $("focus-range").hidden = !$("focus-manual").checked;
  if (["resolution", "fps", "fit"].includes(id)) configureOutput();
  if (id !== "fit") sendSettings();
  saveSettings();
};
$("bitrate").onchange = () => {
  if (!$("bitrate").checkValidity() || !Number.isInteger(Number($("bitrate").value)) || Number($("bitrate").value) < 500 || Number($("bitrate").value) > 100000) {
    $("bitrate-note").textContent = "Введи целое число от 500 до 100 000 кбит/с.";
    $("bitrate").reportValidity();
    return;
  }
  bitrateKbps = Number($("bitrate").value);
  $("bitrate-note").textContent = `Лимит передачи ${bitrateKbps / 1000} Мбит/с. Фактический битрейт показан ниже.`;
  saveSettings();
  sendSettings();
};
let focusTimer;
$("focus-position").oninput = () => {
  $("focus-value").value = $("focus-position").value + "%";
  clearTimeout(focusTimer); focusTimer = setTimeout(sendSettings, 150);
};
$("exposure").oninput = () => {
  output.brightness = Number($("exposure").value);
  output.draw();
  $("exposure-value").value = $("exposure").value;
};
$("exposure").title = "Яркость выходного изображения";
for (const id of ["grid-button", "mirror-button"]) $(id).onclick = () => {
  const active = $(id).getAttribute("aria-pressed") !== "true";
  $(id).setAttribute("aria-pressed", String(active));
  if (id === "grid-button") $("guides").hidden = !active;
  else { output.mirror = active; output.draw(); }
};
$("fullscreen").onclick = () => $("screen").requestFullscreen().catch(error => message(error.message));
$("reset").onclick = () => {
  $("camera").value = "rear"; $("resolution").value = "1080"; $("fps").value = "60";
  bitrateKbps = 10000; $("bitrate").value = "10000";
  $("bitrate-note").textContent = "Лимит передачи 10 Мбит/с. Фактический битрейт показан ниже.";
  $("focus-auto").checked = true; $("focus-position").value = "50"; $("focus-value").value = "50%";
  $("focus-range").hidden = true; $("exposure").value = "0"; $("exposure").oninput();
  $("fit").value = "contain"; configureOutput(); sendSettings(); saveSettings();
};
function help() { $("pair-dialog").showModal(); }
$("help").onclick = help; document.querySelector("[data-pair]").onclick = help;
$("connection").onclick = () => {
  if (connected) { link.send({ type: "stop" }); closePeer(); } else help();
};
$("virtual-camera").onclick = () => {
  virtualWanted = virtualError ? true : !virtualWanted;
  virtualError = "";
  saveSettings();
  void reconcileVirtual();
};
$("record").onclick = async () => {
  if (recordStarting) return;
  if (recorder?.state === "recording") { recorder.stop(); return; }
  recordStarting = true; lockFormat(true);
  try {
    const type = ["video/webm;codecs=vp8", "video/webm", "video/mp4"].find(t => MediaRecorder.isTypeSupported(t));
    if (window.kadr) {
      const accepted = await window.kadr.recordingStart(type?.includes("mp4") ? "mp4" : "webm");
      if (!accepted) return;
    }
    if (!connected) throw new Error("iPhone отключился");
    chunks = [];
    writeQueue = Promise.resolve();
    outputStream = output.stream();
    recorder = new MediaRecorder(outputStream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: output.height === 2160 ? 50000000 : 20000000 });
    recorder.ondataavailable = event => {
      if (!event.data.size) return;
      if (!window.kadr) { chunks.push(event.data); return; }
      writeQueue = writeQueue.then(async () => window.kadr.recordingChunk(new Uint8Array(await event.data.arrayBuffer())));
      writeQueue.catch(error => {
        $("record-status").textContent = "Ошибка сохранения: " + error.message;
        if (recorder.state === "recording") recorder.stop();
      });
    };
    recorder.onstop = async () => {
      $("record").disabled = true;
      try {
        await writeQueue;
        if (window.kadr) await window.kadr.recordingStop();
        else {
          const blob = new Blob(chunks, { type: recorder.mimeType });
          const url = URL.createObjectURL(blob), a = document.createElement("a");
          a.href = url; a.download = "kadr-" + Date.now() + (blob.type.includes("mp4") ? ".mp4" : ".webm");
          a.click(); setTimeout(() => URL.revokeObjectURL(url), 60000);
        }
        $("record-status").textContent = "Запись сохранена.";
      } catch (error) {
        await window.kadr?.recordingStop();
        $("record-status").textContent = "Ошибка записи: " + error.message;
      } finally {
        outputStream?.getTracks().forEach(track => track.stop());
        $("record").disabled = !connected;
        $("record").textContent = "Начать запись";
        lockFormat(false);
      }
    };
    recorder.onerror = event => { $("record-status").textContent = event.error?.message || "Ошибка записи"; };
    recorder.start(1000); $("record").textContent = "Остановить запись";
    $("record-status").textContent = "Идёт запись.";
  } catch (error) {
    await window.kadr?.recordingStop();
    outputStream?.getTracks().forEach(track => track.stop());
    $("record-status").textContent = error.message;
  } finally {
    recordStarting = false;
    lockFormat(recorder?.state === "recording");
  }
};
configureOutput();
setConnected(false);
fetch("/api/config").then(response => {
  if (!response.ok) throw new Error("Открой окно на ПК через http://127.0.0.1:8080");
  return response.json();
}).then(config => {
  $("pair-qr").src = "/qr.png";
  $("setup-qr").src = "/setup-qr.png";
  $("subnet").textContent = config.subnet;
  $("network").replaceChildren(...config.networks.map(item => {
    const option = document.createElement("option"); option.value = item.address;
    option.textContent = item.name + " — " + item.address + (item.virtual ? " (VPN / виртуальная)" : "");
    option.selected = item.address === config.host; return option;
  }));
  $("network").disabled = !window.kadr;
  $("network").onchange = async () => {
    try { await window.kadr.network($("network").value); } catch (error) { message(error.message); }
  };
  $("copy-subnet").onclick = () => navigator.clipboard.writeText(config.subnet).then(() => {
    $("copy-subnet").textContent = "Скопировано";
  }).catch(error => message(error.message));
  $("check-network").onclick = async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    try {
      const response = await fetch(config.setupUrl, { signal: controller.signal, mode: "cors" });
      $("network-check").textContent = response.ok ? "Сервер доступен по домашнему адресу. Проверь открытие на iPhone." : "Сервер вернул ошибку " + response.status;
    } catch { $("network-check").textContent = "Домашний адрес недоступен. Проверь VPN и брандмауэр."; }
    finally { clearTimeout(timeout); }
  };
  for (const [id, url] of [["pair-url", config.pairUrl], ["setup-url", config.setupUrl]]) {
    $(id).href = url; $(id).textContent = url;
  }
  link = new CameraLink("desktop", config.token, receive, text => {
    message(text); if (text.includes("закрыто")) closePeer();
  });
  help();
}).catch(error => message(error.message));
for (const [tab, step] of [["setup-tab", "setup-step"], ["camera-tab", "camera-step"]]) $(tab).onclick = () => {
  $("setup-step").hidden = step !== "setup-step"; $("camera-step").hidden = step !== "camera-step";
  $("setup-tab").setAttribute("aria-pressed", String(step === "setup-step"));
  $("camera-tab").setAttribute("aria-pressed", String(step === "camera-step"));
};
$("update").hidden = !window.kadr;
if (window.kadr) {
  window.kadr.info().then(info => {
    nativeReady = info.nativeAvailable;
    void reconcileVirtual();
    document.querySelector(".brand small").textContent = "v" + info.version;
  });
  let updateState = { state: "idle" };
  function showUpdate(data) {
    updateState = data;
    $("app-status").textContent = data.text;
    $("update").disabled = data.state === "checking";
    $("update").textContent = data.state === "checking" ? "Проверяем…" : "Проверить обновления";
    $("update-banner").hidden = !["available", "progress", "downloaded"].includes(data.state);
    $("update-title").textContent = data.state === "downloaded" ? "Обновление готово" : "Доступна версия " + (data.version || "");
    $("update-text").textContent = data.text;
    $("update-action").disabled = data.state === "progress";
    $("update-action").textContent = data.state === "downloaded" ? "Установить и перезапустить" : data.state === "progress" ? "Загружаем…" : "Загрузить обновление";
  }
  window.kadr.onUpdate(showUpdate);
  window.kadr.updateStatus().then(showUpdate).catch(error => { $("app-status").textContent = error.message; });
  $("update").onclick = async () => {
    $("update").disabled = true;
    try { showUpdate(await window.kadr.updateCheck()); }
    catch (error) { $("app-status").textContent = "Проверка обновлений: " + error.message; }
    finally { $("update").disabled = false; }
  };
  $("update-action").onclick = async () => {
    try {
      if (updateState.state === "downloaded") {
        if (recorder?.state === "recording" || recordStarting || virtualActive) {
          $("update-text").textContent = "Останови запись и камеру Windows перед установкой обновления.";
          return;
        }
        await window.kadr.updateInstall();
      } else showUpdate(await window.kadr.updateDownload());
    } catch (error) { $("update-text").textContent = error.message; }
  };
}
