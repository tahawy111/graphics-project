"use strict";

// =========================================================================
// 7. مراجع عناصر واجهة المستخدم (HUD DOM References)
// =========================================================================
const ui = {
  overlay: document.getElementById("ui-overlay"),
  statusChip: document.getElementById("parking-status-chip"),
  statusLabel: document.getElementById("status-label"),
  gearBadge: document.getElementById("gear-badge"),
  speedLabel: document.getElementById("speed-label"),
  spotsLabel: document.getElementById("spots-label"),
  toast: document.getElementById("hud-toast"),

  camBtns: Array.from(document.querySelectorAll(".cam-btn")),
  bayBtns: Array.from(document.querySelectorAll(".bay-btn")),
  btnSteerLeft: document.getElementById("btn-steer-left"),
  btnSteerRight: document.getElementById("btn-steer-right"),
  btnDriveForward: document.getElementById("btn-drive-forward"),
  btnDriveBackward: document.getElementById("btn-drive-backward"),

  btnEnginePower: document.getElementById("btn-engine-power"),
  btnSound: document.getElementById("btn-sound"),
  btnDayNight: document.getElementById("btn-day-night"),
  btnShortcuts: document.getElementById("btn-shortcuts"),
  btnCloseShortcuts: document.getElementById("btn-close-shortcuts"),
  shortcutsModal: document.getElementById("shortcuts-modal"),
  btnResetCamera: document.getElementById("btn-reset-camera"),
  btnFullscreen: document.getElementById("btn-fullscreen"),
  btnToggleUI: document.getElementById("btn-toggle-ui"),

  btnCarToggle: document.getElementById("btn-car-toggle"),
  carPanelBody: document.getElementById("car-panel-body"),
  carPillLabel: document.getElementById("car-pill-label"),
  carModelBtns: Array.from(document.querySelectorAll(".car-model-btn")),
  btnScaleToggle: document.getElementById("btn-scale-toggle"),
  scalePanelBody: document.getElementById("scale-panel-body"),
  btnResetScale: document.getElementById("btn-reset-scale"),
  sliderWhole: document.getElementById("slider-scale-whole"),
  sliderBody: document.getElementById("slider-scale-body"),
  sliderWheels: document.getElementById("slider-scale-wheels"),
  valWhole: document.getElementById("val-scale-whole"),
  valBody: document.getElementById("val-scale-body"),
  valWheels: document.getElementById("val-scale-wheels"),

  btnGateToggle: document.getElementById("btn-gate-toggle"),
  gateDot: document.getElementById("gate-dot"),
  btnGateText: document.getElementById("btn-gate-text"),

  btnLightsToggle: document.getElementById("btn-lights-toggle"),
  lightsDot: document.getElementById("lights-dot"),
  btnLightsText: document.getElementById("btn-lights-text"),

  btnAutoPark: document.getElementById("btn-autopark"),
  autoParkIcon: document.getElementById("autopark-icon"),
  btnAutoParkText: document.getElementById("btn-autopark-text"),
  btnResetCar: document.getElementById("btn-reset-car"),
};

let toastTimer = null;
function showToast(message, tone = "info", duration = 2600) {
  ui.toast.textContent = message;
  ui.toast.className = `hud-toast visible tone-${tone}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    ui.toast.classList.remove("visible");
  }, duration);
}

function syncHUDButtons() {
  // زر البوابة
  ui.btnGateToggle.classList.toggle("is-open", state.gateOpen);
  ui.gateDot.className = `chip-dot ${state.gateOpen ? "dot-open" : "dot-closed"}`;
  ui.btnGateText.textContent = state.gateOpen ? "Close Gate" : "Open Gate";

  // زر المصابيح
  ui.btnLightsToggle.classList.toggle("is-on", state.lightsOn);
  ui.lightsDot.className = `chip-dot ${state.lightsOn ? "dot-light" : "dot-off"}`;
  ui.btnLightsText.textContent = state.lightsOn ? "Lights: ON" : "Lights: OFF";

  // زر الركن التلقائي
  ui.btnAutoPark.classList.toggle("is-active", state.autoPark.active);
  ui.autoParkIcon.textContent = state.autoPark.active ? "■" : "▶";
  ui.btnAutoParkText.textContent = state.autoPark.active ? "Stop Park" : "Auto-Park";

  // أزرار المواقف المستهدفة
  for (const btn of ui.bayBtns) {
    btn.classList.toggle("active", btn.dataset.bay === state.targetBayId);
  }

  // أزرار الكاميرا
  for (const btn of ui.camBtns) {
    btn.classList.toggle("active", btn.dataset.cam === state.cam.mode);
  }

  // الوضع الليلي
  document.body.classList.toggle("night-mode", state.nightMode);
}

const lastHud = { kmh: -1, gear: "", gearCls: "", spots: "", statusCls: "", statusText: "" };
function updateTelemetryHUD() {
  const absSpeed = Math.abs(state.car.speed);
  const kmh = Math.round(absSpeed * 4.2);
  if (kmh !== lastHud.kmh) {
    lastHud.kmh = kmh;
    ui.speedLabel.textContent = `${kmh} km/h`;
  }

  let gear = "P";
  let gearCls = "gear-p";
  if (!state.engineOn) {
    gear = "OFF";
    gearCls = "gear-off";
  } else if (state.car.speed > 0.15) {
    gear = `D${state.car.gearNum || 1}`;
    gearCls = "gear-d";
  } else if (state.car.speed < -0.15) {
    gear = "R";
    gearCls = "gear-r";
  }
  if (gear !== lastHud.gear) {
    lastHud.gear = gear;
    ui.gearBadge.textContent = gear;
  }
  if (gearCls !== lastHud.gearCls) {
    lastHud.gearCls = gearCls;
    ui.gearBadge.className = `gear-badge ${gearCls}`;
  }

  // حساب عدد المواقف الفارغة (يتغير فور نجاح ركن سيارة اللاعب!)
  const freeCount = VACANT_BAYS.length - (state.parkedBayId ? 1 : 0);
  const spotsText = `${freeCount} / ${PARKING_BAYS.length} Free`;
  if (spotsText !== lastHud.spots) {
    lastHud.spots = spotsText;
    ui.spotsLabel.textContent = spotsText;
  }

  // شارة الحالة الرئيسية (تحديث الـ DOM عند التغيّر فقط لمنع التقطيع)
  let statusCls = "glass-chip status-chip";
  let statusText = "Ready";
  if (state.collisionTimer > 0) {
    statusCls += state.collisionText === "Gate Closed" ? " is-gate" : " is-collision";
    statusText = state.collisionText || "Collision!";
  } else if (state.autoPark.active) {
    statusCls += " is-autoparking";
    if (state.autoPark.recovery && state.autoPark.recovery.active) {
      statusText = state.autoPark.recovery.dir < 0 ? "Reversing (Clearance)" : "Adjusting Forward";
    } else {
      const curWp = state.autoPark.waypoints[state.autoPark.wpIndex];
      const prefix = curWp && curWp.gear === "R" ? "Reversing Out" : "Auto-Parking";
      statusText = `${prefix} → ${state.autoPark.bayId}`;
    }
  } else if (state.parkedBayId) {
    statusCls += " is-parked";
    statusText = `Parked in ${state.parkedBayId} ✓`;
  } else if (absSpeed > 0.18) {
    statusCls += " is-driving";
    statusText = "Driving";
  } else if (!state.gateOpen && state.car.z > LOT.gateZ) {
    statusCls += " is-gate";
    statusText = "Gate Closed";
  }
  if (statusCls !== lastHud.statusCls) {
    lastHud.statusCls = statusCls;
    ui.statusChip.className = statusCls;
  }
  if (statusText !== lastHud.statusText) {
    lastHud.statusText = statusText;
    ui.statusLabel.textContent = statusText;
  }
}


// =========================================================================
// 13. ربط أحداث لوحة المفاتيح والماوس واللمس وأزرار الواجهة
// =========================================================================
function setDriveInput(key, pressed) {
  if (pressed && key !== "brake" && state.autoPark.active) {
    stopAutoPark(false);
  }
  state.input[key] = pressed;
  const arrowMap = {
    left: ui.btnSteerLeft,
    right: ui.btnSteerRight,
    forward: ui.btnDriveForward,
    backward: ui.btnDriveBackward,
  };
  if (arrowMap[key]) arrowMap[key].classList.toggle("is-active", pressed);
}

window.addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k)) {
    e.preventDefault();
  }

  if (k === "w" || k === "arrowup") setDriveInput("forward", true);
  else if (k === "s" || k === "arrowdown") setDriveInput("backward", true);
  else if (k === "a" || k === "arrowleft") setDriveInput("left", true);
  else if (k === "d" || k === "arrowright") setDriveInput("right", true);
  else if (k === " ") setDriveInput("brake", true);
  else if (k === "e" && !e.repeat) toggleEngine();
  else if (k === "g" && !e.repeat) toggleGate();
  else if (k === "l" && !e.repeat) toggleLights();
  else if (k === "m" && !e.repeat) soundEngine.toggleMute();
  else if (k === "n" && !e.repeat) toggleDayNight();
  else if (k === "c" && !e.repeat) cycleCameraMode();
  else if (k === "z" && !e.repeat) cycleCameraZoom();
  else if (k === "p" && !e.repeat) {
    if (state.autoPark.active) stopAutoPark(false);
    else startAutoPark(state.targetBayId);
  } else if (k === "r" && !e.repeat) {
    if (e.shiftKey) resetCar();
    else resetCamera();
  } else if (k === "h" && !e.repeat) {
    ui.overlay.classList.toggle("ui-hidden");
  } else if (k === "f" && !e.repeat) {
    toggleFullscreen();
  } else if (k === "?" && !e.repeat) {
    ui.shortcutsModal.hidden = !ui.shortcutsModal.hidden;
  } else if (k === "escape") {
    ui.shortcutsModal.hidden = true;
  }
});

window.addEventListener("keyup", (e) => {
  const k = e.key.toLowerCase();
  if (k === "w" || k === "arrowup") setDriveInput("forward", false);
  else if (k === "s" || k === "arrowdown") setDriveInput("backward", false);
  else if (k === "a" || k === "arrowleft") setDriveInput("left", false);
  else if (k === "d" || k === "arrowright") setDriveInput("right", false);
  else if (k === " ") setDriveInput("brake", false);
});

// السحب بالماوس أو اللمس لتدوير الكاميرا المدارية + عجلة الماوس للتكبير
let dragging = false;
let lastPointerX = 0;
let lastPointerY = 0;

canvas.addEventListener("pointerdown", (e) => {
  dragging = true;
  lastPointerX = e.clientX;
  lastPointerY = e.clientY;
  canvas.setPointerCapture(e.pointerId);
});

canvas.addEventListener("pointermove", (e) => {
  if (!dragging) return;
  const dx = e.clientX - lastPointerX;
  const dy = e.clientY - lastPointerY;
  lastPointerX = e.clientX;
  lastPointerY = e.clientY;

  if (state.cam.mode !== "orbit") {
    setCameraMode("orbit");
  }
  state.cam.targetYaw -= dx * 0.0065;
  state.cam.targetPitch = clamp(state.cam.targetPitch + dy * 0.0055, 0.16, 1.32);
});

const endDrag = () => {
  dragging = false;
};
canvas.addEventListener("pointerup", endDrag);
canvas.addEventListener("pointercancel", endDrag);

canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  if (state.cam.mode !== "orbit") {
    setCameraMode("orbit");
  }
  state.cam.targetDistance = clamp(state.cam.targetDistance + e.deltaY * 0.015, 8.0, 38.0);
}, { passive: false });

// =========================================================================
// ربط أزرار الأسهم الأربعة (شمال / يمين + قدام / وراء) بدعم اللمس المتعدد (Multi-Touch)
// =========================================================================
const bindArrowBtn = (el, key) => {
  if (!el) return;
  const press = (e) => {
    e.preventDefault();
    el.setPointerCapture?.(e.pointerId);
    setDriveInput(key, true);
  };
  const release = () => {
    setDriveInput(key, false);
  };
  el.addEventListener("pointerdown", press);
  el.addEventListener("pointerup", release);
  el.addEventListener("pointercancel", release);
  el.addEventListener("lostpointercapture", release);
};
bindArrowBtn(ui.btnSteerLeft, "left");
bindArrowBtn(ui.btnSteerRight, "right");
bindArrowBtn(ui.btnDriveForward, "forward");
bindArrowBtn(ui.btnDriveBackward, "backward");

// أزرار الكاميرا واختيار الموقف
for (const btn of ui.camBtns) {
  btn.addEventListener("click", () => setCameraMode(btn.dataset.cam));
}
for (const btn of ui.bayBtns) {
  btn.addEventListener("click", () => {
    state.targetBayId = btn.dataset.bay;
    syncHUDButtons();
    showToast(`Target bay set to ${state.targetBayId}`, "info", 1400);
  });
}

// أزرار الشريط السفلي والعلوي
ui.btnGateToggle.addEventListener("click", () => toggleGate());
ui.btnLightsToggle.addEventListener("click", toggleLights);
ui.btnAutoPark.addEventListener("click", () => {
  if (state.autoPark.active) stopAutoPark(false);
  else startAutoPark(state.targetBayId);
});
ui.btnResetCar.addEventListener("click", resetCar);
if (ui.btnEnginePower) ui.btnEnginePower.addEventListener("click", () => toggleEngine());
if (ui.btnSound) ui.btnSound.addEventListener("click", () => soundEngine.toggleMute());
ui.btnDayNight.addEventListener("click", toggleDayNight);

// تفعيل محرك الصوت تلقائيًا مع أول تفاعل من المستخدم (متطلب المتصفحات)
const unlockAudioOnce = () => soundEngine.unlock();
window.addEventListener("pointerdown", unlockAudioOnce, { passive: true });
window.addEventListener("keydown", unlockAudioOnce, { passive: true });
window.addEventListener("click", unlockAudioOnce, { passive: true });
ui.btnResetCamera.addEventListener("click", cycleCameraZoom);
ui.btnToggleUI.addEventListener("click", () => ui.overlay.classList.toggle("ui-hidden"));

// نافذة الاختصارات
ui.btnShortcuts.addEventListener("click", () => { ui.shortcutsModal.hidden = false; });
ui.btnCloseShortcuts.addEventListener("click", () => { ui.shortcutsModal.hidden = true; });
ui.shortcutsModal.addEventListener("click", (e) => {
  if (e.target === ui.shortcutsModal) ui.shortcutsModal.hidden = true;
});

// ملء الشاشة
function toggleFullscreen() {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
}
ui.btnFullscreen.addEventListener("click", toggleFullscreen);
document.addEventListener("fullscreenchange", () => {
  ui.btnFullscreen.classList.toggle("is-fullscreen", Boolean(document.fullscreenElement));
});

// لوحة اختيار موديل السيارة (حديثة وكلاسيكية)
if (ui.btnCarToggle && ui.carPanelBody) {
  ui.btnCarToggle.addEventListener("click", () => {
    const isOpen = ui.carPanelBody.classList.toggle("open");
    ui.btnCarToggle.setAttribute("aria-expanded", String(isOpen));
    if (isOpen && ui.scalePanelBody.classList.contains("open")) {
      ui.scalePanelBody.classList.remove("open");
      ui.btnScaleToggle.setAttribute("aria-expanded", "false");
    }
  });
}
for (const btn of ui.carModelBtns) {
  btn.addEventListener("click", () => {
    const key = btn.dataset.carModel;
    const cfg = CAR_CATALOG[key];
    if (!cfg) return;
    state.playerCarModel = key;
    if (ui.carPillLabel) ui.carPillLabel.textContent = cfg.label;
    for (const b of ui.carModelBtns) b.classList.toggle("active", b.dataset.carModel === key);
    if (!loadedCarModels[cfg.embedKey]) {
      showToast(`Loading ${cfg.title}...`, "info", 1600);
      loadEmbeddedScriptModel(cfg.embedKey, cfg.scriptUrl);
    } else {
      showToast(`Car: ${cfg.title}`, "success", 1400);
    }
  });
}

// لوحة منزلقات التحجيم (Scaling Matrix)
ui.btnScaleToggle.addEventListener("click", () => {
  const isOpen = ui.scalePanelBody.classList.toggle("open");
  ui.btnScaleToggle.setAttribute("aria-expanded", String(isOpen));
  if (isOpen && ui.carPanelBody && ui.carPanelBody.classList.contains("open")) {
    ui.carPanelBody.classList.remove("open");
    ui.btnCarToggle.setAttribute("aria-expanded", "false");
  }
});
ui.btnResetScale.addEventListener("click", resetScale);

const bindScaleSlider = (slider, outEl, key) => {
  slider.addEventListener("input", () => {
    const val = parseFloat(slider.value);
    state.scale[key] = val;
    outEl.textContent = `${val.toFixed(2)}x`;
  });
};
bindScaleSlider(ui.sliderWhole, ui.valWhole, "whole");
bindScaleSlider(ui.sliderBody, ui.valBody, "body");
bindScaleSlider(ui.sliderWheels, ui.valWheels, "wheels");

// =========================================================================
// 14. حلقة التحديث والرسم الرئيسية (Animation Loop)
// =========================================================================
let lastTime = performance.now();
function frame(now) {
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;
  updateSimulation(dt);
  renderScene();
  requestAnimationFrame(frame);
}

// ضبط الحالة الأولية، تحميل مجسمات السيارات الواقعية، وتشغيل الحلقة
syncHUDButtons();
updateTelemetryHUD();
preloadCarModels();
requestAnimationFrame(frame);
