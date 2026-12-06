"use strict";
(() => {
  const $ = id => document.getElementById(id);
  const key = "motor-effects-v1";
  let state;
  try { state = MotorEffects.normalize(JSON.parse(localStorage.getItem(key))); } catch { state = MotorEffects.defaults(); }
  const storage = new Promise((resolve, reject) => {
    const request = indexedDB.open("motor-local-assets", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("backgrounds");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const asset = async (value, write = false) => {
    const db = await storage;
    return new Promise((resolve, reject) => {
      const tx = db.transaction("backgrounds", write ? "readwrite" : "readonly");
      const store = tx.objectStore("backgrounds"), request = write ? value === null ? store.delete("current") : store.put(value, "current") : store.get("current");
      tx.oncomplete = () => resolve(request.result); tx.onerror = () => reject(tx.error);
    });
  };
  storage.catch(() => {});
  function apply(save = true) {
    output.effects = MotorEffects.normalize(state);
    output.mirror = state.mirror;
    $("mirror-button").setAttribute("aria-pressed", String(state.mirror));
    output.draw();
    if (save) try { localStorage.setItem(key, JSON.stringify(state)); } catch { $("effect-status").textContent = "Не удалось сохранить настройки на этом ПК."; }
    for (const [name] of Object.entries(MotorEffects.ranges)) {
      const input = $("fx-" + name), value = $("fx-value-" + name);
      if (input) { input.value = state[name]; input.disabled = name in state.enabled && !state.enabled[name]; }
      if (value) value.value = name === "temperature" ? state[name] + " K" : name === "zoom" ? state[name] + "%" : name === "gamma" ? state[name].toFixed(2) : name === "hue" ? state[name] + "°" : String(state[name]);
    }
    for (const name of MotorEffects.adjustments) if ($("fx-enable-" + name)) $("fx-enable-" + name).checked = state.enabled[name];
    for (const name of ["whiteBalance", "background", "filter", "effect"]) $("fx-" + name).value = state[name];
    $("fx-temperature").disabled = $("fx-tint").disabled = state.whiteBalance !== "manual";
    $("fx-wb-manual").hidden = state.whiteBalance !== "manual";
    $("fx-privacy-note").hidden = state.background !== "privacy";
    $("fx-blur-row").hidden = !["portrait", "privacy"].includes(state.background);
    $("fx-background-file-row").hidden = state.background !== "image";
    $("fx-effectStrength-row").hidden = state.effect === "none";
    $("fx-rotation").textContent = state.rotation + "°";
    $("fx-mirror").setAttribute("aria-pressed", String(state.mirror));
    if (state.background === "none" && !state.enabled.spotlight) $("effect-status").textContent = "Обработка на этом ПК. Видео остаётся в домашней сети.";
    drawMap();
  }
  for (const [name] of Object.entries(MotorEffects.ranges)) {
    const input = $("fx-" + name);
    if (input) input.oninput = () => { state[name] = Number(input.value); apply(); };
  }
  for (const name of MotorEffects.adjustments) $("fx-enable-" + name).onchange = () => { state.enabled[name] = $("fx-enable-" + name).checked; apply(); };
  for (const name of ["whiteBalance", "background", "filter", "effect"]) $("fx-" + name).onchange = () => { state[name] = $("fx-" + name).value; apply(); };
  output.onEffectStatus = text => { if (state.background !== "none" || state.enabled.spotlight) $("effect-status").textContent = text; else if (/недоступна|сбросила/.test(text)) $("effect-status").textContent = text; };
  $("fx-retry").onclick = () => { output.processingError = null; output.renderer?.resetSegmentation(); output.draw(); };
  $("fx-rotate").onclick = () => { state.rotation = (state.rotation + 90) % 360; apply(); };
  $("fx-mirror").onclick = () => { state.mirror = !state.mirror; apply(); };
  const oldMirror = $("mirror-button").onclick;
  $("mirror-button").onclick = () => { oldMirror(); state.mirror = output.mirror; apply(); };
  $("fx-crop-reset").onclick = () => { Object.assign(state, { zoom: 100, panX: 0, panY: 0, rotation: 0, mirror: false }); apply(); };
  $("fx-fit-contain").onclick = () => setFit("contain");
  $("fx-fit-cover").onclick = () => setFit("cover");
  function setFit(value) { if ($("fit").disabled) { $("effect-status").textContent = "Останови запись и камеру Windows для смены вписывания."; return; } $("fit").value = value; $("fit").dispatchEvent(new Event("change")); output.draw(); }
  $("fx-corrections-reset").onclick = () => {
    const defaults = MotorEffects.defaults();
    for (const name of ["temperature","tint","brightness","hue","saturation","vibrance","contrast","gamma","sharpness","whiteBalance"]) state[name] = defaults[name];
    for (const name of ["brightness","hue","saturation","vibrance","contrast","gamma","sharpness"]) state.enabled[name] = false;
    apply();
  };
  $("fx-background-reset").onclick = () => { const d = MotorEffects.defaults(); for (const name of ["background","filter","effect","blur","spotlight","retouch","effectStrength"]) state[name] = d[name]; state.enabled.spotlight = state.enabled.retouch = false; apply(); };
  let loading = 0;
  async function loadBackground(blob, persist) {
    const ticket = ++loading;
    if (!["image/png", "image/jpeg", "image/webp"].includes(blob.type)) throw new Error("Выбери PNG, JPEG или WebP.");
    if (blob.size > 20 * 1024 * 1024) throw new Error("Выбери изображение размером до 20 МБ.");
    const image = await createImageBitmap(blob, { resizeWidth: 1920, resizeQuality: "high" });
    if (image.height > 8192) { image.close(); throw new Error("Изображение слишком высокое. Выбери обычный пейзажный фон."); }
    if (ticket !== loading) { image.close(); return; }
    output.renderer ||= new EffectsRenderer(text => output.onEffectStatus(text));
    output.renderer.backgroundImage?.close(); output.renderer.setBackground(image);
    if (persist) { await asset(blob, true); state.background = "image"; }
    $("fx-background-name").textContent = blob.name || "Сохранённый фон";
    apply();
  }
  $("fx-background-file").onchange = async () => {
    const blob = $("fx-background-file").files[0]; if (!blob) return;
    $("fx-background-name").textContent = "Загрузка изображения…";
    try { await loadBackground(blob, true); }
    catch (error) { $("fx-background-name").textContent = error.message; }
    finally { $("fx-background-file").value = ""; }
  };
  $("fx-background-clear").onclick = async () => { loading++; output.renderer?.backgroundImage?.close(); if (output.renderer) output.renderer.setBackground(null); state.background = "none"; $("fx-background-name").textContent = "Изображение не выбрано"; apply(); try { await asset(null, true); } catch {} };
  asset().then(blob => { if (blob && !loading) return loadBackground(blob, false); }).catch(() => { $("fx-background-name").textContent = "Не удалось восстановить фон. Выбери изображение заново."; });
  const map = $("crop-map"), ctx = map.getContext("2d");
  let mapLastDraw = 0;
  function drawMap() {
    ctx.fillStyle = "#11150f"; ctx.fillRect(0,0,map.width,map.height);
    if (feed.readyState >= 2) ctx.drawImage(output.canvas,0,0,map.width,map.height);
    ctx.strokeStyle = "#d1e5a6"; ctx.lineWidth = 2; ctx.strokeRect(1,1,map.width-2,map.height-2);
    ctx.fillStyle = "#d1e5a6"; ctx.fillRect(map.width/2-5,map.height/2,10,1); ctx.fillRect(map.width/2,map.height/2-5,1,10);
  }
  output.listeners.add(() => { if ($("crop-panel").open && performance.now()-mapLastDraw > 100) { mapLastDraw = performance.now(); drawMap(); } });
  let drag;
  map.onpointerdown = event => { drag = { x: event.clientX, y: event.clientY, panX: state.panX, panY: state.panY }; map.setPointerCapture(event.pointerId); };
  map.onpointermove = event => { if (!drag) return; const rect = map.getBoundingClientRect(); state.panX = Math.max(-100,Math.min(100,drag.panX+(event.clientX-drag.x)/rect.width*200)); state.panY = Math.max(-100,Math.min(100,drag.panY+(event.clientY-drag.y)/rect.height*200)); apply(); };
  map.onpointerup = map.onpointercancel = () => { drag = null; };
  const oldReset = $("reset").onclick;
  $("reset").onclick = () => { oldReset(); state = MotorEffects.defaults(); output.renderer?.resetSegmentation(); apply(); };
  window.motorEffects = { getState: () => structuredClone(state), setState: next => { state = MotorEffects.normalize(next); apply(); } };
  apply(false);
})();
