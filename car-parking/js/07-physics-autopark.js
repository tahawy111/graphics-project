"use strict";

// =========================================================================
// 8. كشف التصادم ثنائي الأبعاد (2D SAT: OBB للسيارة × AABB للعوائق)
// =========================================================================
/** تُرجع أركان السيارة الأربعة في المستوى الأفقي (X, Z) بعد التدوير والتحجيم. */
function getCarCorners(x, z, yaw) {
  const hw = CAR_SPECS.halfWidth * state.scale.whole * Math.max(0.9, state.scale.body);
  const hl = CAR_SPECS.halfLength * state.scale.whole * Math.max(0.9, state.scale.body);
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  // المحاور المحلية: Right = (cos, -sin)، Forward = (-sin, -cos)
  const rx = c * hw, rz = -s * hw;
  const fx = -s * hl, fz = -c * hl;
  return [
    { x: x + fx + rx, z: z + fz + rz },
    { x: x + fx - rx, z: z + fz - rz },
    { x: x - fx - rx, z: z - fz - rz },
    { x: x - fx + rx, z: z - fz + rz },
  ];
}

function projectOntoAxis(corners, ax, az) {
  let min = Infinity;
  let max = -Infinity;
  for (const p of corners) {
    const proj = p.x * ax + p.z * az;
    if (proj < min) min = proj;
    if (proj > max) max = proj;
  }
  return { min, max };
}

function obbIntersectsAABB(corners, yaw, box) {
  const boxCorners = [
    { x: box.minX, z: box.minZ },
    { x: box.maxX, z: box.minZ },
    { x: box.maxX, z: box.maxZ },
    { x: box.minX, z: box.maxZ },
  ];
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const axes = [
    [1, 0],
    [0, 1],
    [c, -s],
    [-s, -c],
  ];
  for (const [ax, az] of axes) {
    const p1 = projectOntoAxis(corners, ax, az);
    const p2 = projectOntoAxis(boxCorners, ax, az);
    if (p1.max <= p2.min || p2.max <= p1.min) return false;
  }
  return true;
}

/** تفحص إذا كان الموضع المقترح للسيارة يصطدم بأي سور أو سيارة أو بالبوابة المغلقة. */
function findCollision(x, z, yaw) {
  const corners = getCarCorners(x, z, yaw);

  // حدود طريق الدخول والشارع الرئيسي الممتد خارج البوابة
  for (const p of corners) {
    if (p.z > ROAD_BOUNDS.maxZ) return { name: "Road Curb" };
    if (p.z > ROAD_BOUNDS.avenueStartZ) {
      // حرية قيادة كاملة على طول الشارع الرئيسي الممتد من -66 إلى +66
      if (p.x < ROAD_BOUNDS.avenueMinX || p.x > ROAD_BOUNDS.avenueMaxX) {
        return { name: "Road End" };
      }
    } else if (p.z > LOT.gateZ + 0.6) {
      // ممر الدخول بين البوابة والشارع الرئيسي
      if (Math.abs(p.x) > ROAD_BOUNDS.approachHalfWidth) {
        return { name: "Approach Curb" };
      }
    }
  }

  // البوابة المغلقة
  if (state.gateAngle < 0.85 && obbIntersectsAABB(corners, yaw, GATE_OBSTACLE)) {
    return GATE_OBSTACLE;
  }

  // الأسوار وكشك الحارس والسيارات المركونة
  for (const obs of STATIC_OBSTACLES) {
    if (obbIntersectsAABB(corners, yaw, obs)) return obs;
  }

  return null;
}

/**
 * تحدد موقع السيارة الكامل بالنسبة للبوابة باستخدام أركانها الأربعة:
 * - "inside": السيارة بالكامل داخل الجراج (شمال البوابة بهامش أمان 0.8م)
 * - "outside": السيارة بالكامل خارج الجراج (جنوب البوابة بهامش أمان 0.8م)
 * - "crossing": السيارة تعبر البوابة أو قريبة منها حاليًا
 */
function getCarGateSide() {
  const corners = getCarCorners(state.car.x, state.car.z, state.car.yaw);
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of corners) {
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  if (maxZ < LOT.gateZ - 0.8) return "inside";
  if (minZ > LOT.gateZ + 0.8) return "outside";
  return "crossing";
}

// =========================================================================
// 9. التحقق من نجاح الركن في أي موقف فارغ
// =========================================================================
function checkParkingSuccess() {
  if (Math.abs(state.car.speed) > 0.45) {
    return null;
  }
  for (const bay of VACANT_BAYS) {
    const dx = state.car.x - bay.x;
    const dz = state.car.z - bay.z;
    const isHorizontal = Math.abs(Math.sin(bay.heading)) > 0.7;

    const lateralErr = isHorizontal ? Math.abs(dz) : Math.abs(dx);
    const longErr    = isHorizontal ? Math.abs(dx) : Math.abs(dz);

    // نسمح بالركن وجهًا أو خلفًا (فارق زاوية ±16 درجة)
    const diffForward = Math.abs(shortestAngleDiff(state.car.yaw, bay.heading));
    const diffReverse = Math.abs(shortestAngleDiff(state.car.yaw, bay.heading + Math.PI));
    const angleErr = Math.min(diffForward, diffReverse);

    if (lateralErr <= 0.62 && longErr <= 0.88 && angleErr <= 0.28) {
      return bay.id;
    }
  }
  return null;
}


// =========================================================================
// 10. نظام التحكم: المحرك، البوابة، الركن التلقائي، إعادة الضبط، الإدخال
// =========================================================================
function toggleEngine(forceState) {
  const next = typeof forceState === "boolean" ? forceState : !state.engineOn;
  if (next === state.engineOn) return;
  state.engineOn = next;
  if (ui.btnEnginePower) ui.btnEnginePower.classList.toggle("is-on", state.engineOn);
  if (state.engineOn) {
    state.car.engineStarterTimer = 0.85;
    state.car.gearNum = 1;
    soundEngine.playEngineStart();
    showToast("Engine Started ✓", "success", 1600);
  } else {
    stopAutoPark(true);
    state.car.gearNum = 1;
    state.car.shiftCutTimer = 0;
    soundEngine.playEngineStop();
    showToast("Engine Stopped", "warning", 1600);
  }
  updateTelemetryHUD();
}

function toggleGate(forceState) {
  state.gateOpen = typeof forceState === "boolean" ? forceState : !state.gateOpen;
  // حفظ الجهة التي فُتحت منها البوابة حتى تُغلق تلقائيًا بعد عبور السيارة بالكامل
  state.gateOpenedFromSide = state.gateOpen ? getCarGateSide() : null;
  soundEngine.playGateSound(state.gateOpen);
  syncHUDButtons();
  showToast(state.gateOpen ? "Gate opening..." : "Gate closing...", "info", 1600);
}

function toggleLights() {
  state.lightsOn = !state.lightsOn;
  syncHUDButtons();
}

function toggleDayNight() {
  state.nightMode = !state.nightMode;
  syncHUDButtons();
}

function setCameraMode(mode) {
  state.cam.mode = mode;
  syncHUDButtons();
}

function cycleCameraMode() {
  const order = ["orbit", "chase", "top"];
  const next = order[(order.indexOf(state.cam.mode) + 1) % order.length];
  setCameraMode(next);
  showToast(`Camera: ${next.toUpperCase()}`, "info", 1300);
}

// أطوار الزوم الثلاثة (قريب / متوسط / بعيد) وتعمل على جميع أوضاع الكاميرا
const ZOOM_PRESETS = [
  { label: "Close",  chaseDist: 5.5,  chaseHeight: 2.3,  orbitDist: 12.0, topHeight: 20.0 },
  { label: "Medium", chaseDist: 7.4,  chaseHeight: 3.15, orbitDist: 19.5, topHeight: 29.0 },
  { label: "Far",    chaseDist: 11.2, chaseHeight: 4.8,  orbitDist: 28.5, topHeight: 38.0 },
];

function cycleCameraZoom() {
  state.cam.zoomLevel = (state.cam.zoomLevel + 1) % ZOOM_PRESETS.length;
  const preset = ZOOM_PRESETS[state.cam.zoomLevel];
  state.cam.targetDistance = preset.orbitDist;
  showToast(`Camera Zoom: ${preset.label}`, "info", 1200);
}

function resetCamera() {
  state.cam.mode = "orbit";
  state.cam.zoomLevel = 1; // العودة تلقائيًا إلى الزوم المتوسط
  state.cam.targetYaw = 0.42;
  state.cam.targetPitch = 0.48;
  state.cam.targetDistance = ZOOM_PRESETS[1].orbitDist;
  syncHUDButtons();
}

function stopAutoPark(silent = false) {
  if (!state.autoPark.active) return;
  state.autoPark.active = false;
  state.autoPark.waypoints = [];
  state.autoPark.wpIndex = 0;
  state.autoPark.shifting = false;
  state.autoPark.recovery = { active: false, dir: -1, steer: 0, timer: 0, moved: 0, attempts: 0 };
  syncHUDButtons();
  if (!silent) {
    showToast("Auto-Park cancelled — manual control active", "info", 1800);
  }
}

/** تفحص المسافة الخالية أمام أو خلف السيارة على قوس دائري وفق نموذج الدراجة قبل التحرك. */
function probeArcClearance(x, z, yaw, steer, dir, maxDist = 2.8, step = 0.45) {
  let cx = x;
  let cz = z;
  let cy = yaw;
  let traveled = 0;
  const steps = Math.ceil(maxDist / step);
  for (let i = 0; i < steps; i++) {
    const ds = Math.min(step, maxDist - traveled);
    cy = cy + ((dir * ds) / CAR_SPECS.wheelbase) * Math.tan(steer);
    cx = cx - Math.sin(cy) * dir * ds;
    cz = cz - Math.cos(cy) * dir * ds;
    const hit = findCollision(cx, cz, cy);
    if (hit && !(hit.isGate && state.gateOpen)) {
      return { hit, clearDist: traveled };
    }
    traveled += ds;
  }
  return { hit: null, clearDist: traveled };
}

/** تختار أفضل زاوية التفاف للخروج بالرجوع أو للأمام لتوفير أكبر مساحة دوران متاحة. */
function pickBestEscapeArc(car, dir, desiredSteerSign) {
  const sign = desiredSteerSign >= 0 ? 1 : -1;
  const candidates = [
    sign * CAR_SPECS.maxSteer,
    0,
    -sign * CAR_SPECS.maxSteer,
    sign * 0.35,
    -sign * 0.35,
  ];
  let bestSteer = candidates[0];
  let bestDist = -1;
  for (const s of candidates) {
    const res = probeArcClearance(car.x, car.z, car.yaw, s, dir, 4.2, 0.45);
    // أفضلية طفيفة للاتجاه المرغوب عند تساوي المسافة
    const score = res.clearDist + (Math.sign(s) === sign ? 0.08 : 0);
    if (score > bestDist) {
      bestDist = score;
      bestSteer = s;
    }
  }
  return { steer: bestSteer, clearDist: bestDist };
}

/**
 * تبني مسار ركن ذكي ثنائي الغيار (رجوع للخلف R + قيادة للأمام D):
 * - إذا كانت السيارة خارج الجراج أو على الشارع الممتد: تدخل عبر البوابة في مسار أمامي D.
 * - إذا كانت داخل موقف أو وسط الساحة: ترجع بظهرها أولًا (R) إلى محور الساحة الجنوبي
 *   المفتوح (z ≈ 7.6) لتنتهي ومقدمتها متجهة شمالًا، ثم تتبع المسار الأمامي المضمون
 *   AUTOPARK_PATHS نحو الموقف الجديد بدون أي تصادم أو دوران زائد.
 */
function buildAutoParkWaypoints(bayId) {
  const car = state.car;
  const waypoints = [];

  // 1) الدخول من خارج الجراج أو من الشارع الرئيسي الممتد عبر البوابة (غيار أمامي D)
  if (car.z > LOT.gateZ - 2.0) {
    if (car.z > 21.5 && Math.abs(car.x) > 5.5) {
      if (Math.abs(car.x) > 22.0) {
        waypoints.push({ x: car.x * 0.35, z: 31.0, gear: "D" });
      }
      waypoints.push({ x: 0.0, z: 29.0, gear: "D" });
      waypoints.push({ x: 0.0, z: 20.5, gear: "D" });
    } else if (car.z > 20.5 && Math.abs(car.x) > 1.2) {
      waypoints.push({ x: 0.0, z: 25.0, gear: "D" });
      waypoints.push({ x: 0.0, z: 20.0, gear: "D" });
    }
    if (Math.abs(car.x) > 0.65 && car.z > LOT.gateZ + 1.5) {
      waypoints.push({ x: 0.0, z: LOT.gateZ + 2.0, gear: "D" });
    }
    waypoints.push({ x: 0.0, z: 7.4, gear: "D" });
    for (const pt of AUTOPARK_PATHS[bayId]) {
      waypoints.push({ x: pt.x, z: pt.z, gear: "D" });
    }
    return waypoints;
  }

  // 2) السيارة داخل الجراج: الرجوع بظهرها (R) لمحور الساحة الجنوبي المفتوح
  const targetBay = BAY_MAP[bayId];
  const hubX = targetBay.x > 0 ? -1.6 : 1.6;

  if (car.z < -5.2 && Math.cos(car.yaw) > 0.2) {
    waypoints.push({ x: car.x, z: 0.2, gear: "R" });
    waypoints.push({ x: hubX, z: 7.6, gear: "R" });
  } else if (car.x < -7.5 && Math.sin(car.yaw) > 0.2) {
    waypoints.push({ x: -5.2, z: car.z, gear: "R" });
    waypoints.push({ x: hubX, z: 7.6, gear: "R" });
  } else if (car.x > 7.5 && Math.sin(car.yaw) < -0.2) {
    waypoints.push({ x: 5.2, z: car.z, gear: "R" });
    waypoints.push({ x: hubX, z: 7.6, gear: "R" });
  } else if (car.z < 5.5) {
    waypoints.push({ x: hubX, z: 7.6, gear: "R" });
  }

  // 3) بعد التموضع الآمن بالخلف، نتبع نفس المسار الأمامي المجرّب والمضمون نحو الموقف المستهدف
  for (const pt of AUTOPARK_PATHS[bayId]) {
    waypoints.push({ x: pt.x, z: pt.z, gear: "D" });
  }

  return waypoints;
}

function startAutoPark(bayId = state.targetBayId) {
  const bay = BAY_MAP[bayId];
  if (!bay || bay.occupied) return;
  if (!state.engineOn) {
    showToast("Engine is OFF — press Power (E) to start!", "warning", 2000);
    return;
  }

  state.targetBayId = bayId;
  // فتح البوابة تلقائيًا فقط إذا كانت السيارة خارج الجراج أو قريبة من المدخل
  if (state.car.z > LOT.gateZ - 2.0) {
    state.gateOpen = true;
    state.gateOpenedFromSide = getCarGateSide();
  }
  state.parkedBayId = null;
  state.wasParked = false;
  state.collisionTimer = 0;

  const waypoints = buildAutoParkWaypoints(bayId);
  let startsInReverse = waypoints.length > 0 && waypoints[0].gear === "R";

  state.autoPark.active = true;
  state.autoPark.bayId = bayId;
  state.autoPark.waypoints = waypoints;
  state.autoPark.wpIndex = 0;
  state.autoPark.shifting = false;
  state.autoPark.recovery = { active: false, dir: -1, steer: 0, timer: 0, moved: 0, attempts: 0 };

  // فحص استباقي: لو كانت السيارة متوقفة مباشرةً أمام عائق وأول خطوة للأمام، ترجع للخلف تلقائيًا لتوفير مساحة دوران!
  if (!startsInReverse && waypoints.length > 0) {
    const fwdProbe = probeArcClearance(state.car.x, state.car.z, state.car.yaw, 0, 1, 2.3, 0.4);
    const revProbe = probeArcClearance(state.car.x, state.car.z, state.car.yaw, 0, -1, 1.8, 0.4);
    if (fwdProbe.hit && fwdProbe.clearDist < 2.2 && revProbe.clearDist >= 1.2) {
      const nextWp = waypoints[0];
      const desiredAngle = Math.atan2(-(nextWp.x - state.car.x), -(nextWp.z - state.car.z));
      const sign = shortestAngleDiff(state.car.yaw, desiredAngle) >= 0 ? -1 : 1;
      const esc = pickBestEscapeArc(state.car, -1, sign);
      state.autoPark.recovery = { active: true, dir: -1, steer: esc.steer, timer: 0, moved: 0, attempts: 1 };
      startsInReverse = true;
    }
  }

  syncHUDButtons();
  showToast(
    startsInReverse ? `Reversing for clearance → Bay ${bayId}...` : `Auto-Parking into Bay ${bayId}...`,
    "info",
    2400
  );
}

function resetCar() {
  stopAutoPark(true);
  state.car.x = 0.0;
  state.car.z = 15.8;
  state.car.yaw = 0.0;
  state.car.speed = 0.0;
  state.car.steerAngle = 0.0;
  state.car.wheelSpin = 0.0;
  state.car.pitch = 0.0;
  state.car.roll = 0.0;
  state.car.braking = false;
  state.car.reversing = false;
  state.parkedBayId = null;
  state.wasParked = false;
  state.collisionTimer = 0;
  state.collisionText = "";
  state.gateOpen = false;
  state.gateOpenedFromSide = null;
  syncHUDButtons();
  showToast("Car reset to entrance", "info", 1600);
}

function resetScale() {
  state.scale.whole = 1.0;
  state.scale.body = 1.0;
  state.scale.wheels = 1.0;
  ui.sliderWhole.value = "1";
  ui.sliderBody.value = "1";
  ui.sliderWheels.value = "1";
  ui.valWhole.textContent = "1.00x";
  ui.valBody.textContent = "1.00x";
  ui.valWheels.textContent = "1.00x";
}

// =========================================================================
// 11. تحديث الفيزياء والركن التلقائي وحركة البوابة والكاميرا
// =========================================================================
function updateSimulation(dt) {
  state.elapsed += dt;

  // 1) تحريك ذراع البوابة بسلاسة حول محور Z
  const targetGateAngle = state.gateOpen ? 1.48 : 0.0;
  state.gateAngle = lerp(state.gateAngle, targetGateAngle, clamp(dt * 4.5, 0, 1));

  // 2) انتقال سلس لإضاءة النهار/الليل
  const targetNight = state.nightMode ? 1.0 : 0.0;
  state.nightFactor = lerp(state.nightFactor, targetNight, clamp(dt * 3.2, 0, 1));

  // 3) تقليل مؤقت تنبيه التصادم
  if (state.collisionTimer > 0) {
    state.collisionTimer = Math.max(0, state.collisionTimer - dt);
  }

  const car = state.car;
  let throttle = 0;
  let steerInput = 0;
  let brakeHeld = false;

  if (state.autoPark.active) {
    // منطق القيادة الذاتية ثنائي الغيار (Pure-Pursuit للأمام D وللخلف R) + استعادة ذكية أمام العوائق
    const bay = BAY_MAP[state.autoPark.bayId];
    const rec = state.autoPark.recovery;

    // أ) وضع الاستعادة التلقائية (3-Point Turn): الرجوع أو التقدم قليلًا لإفساح مجال للدوران وتفادي العائق
    if (rec && rec.active) {
      const needsRecPause = (rec.dir < 0 && car.speed > 0.15) || (rec.dir > 0 && car.speed < -0.15);
      if (needsRecPause) {
        state.autoPark.shifting = true;
        car.braking = true;
        car.reversing = false;
        car.steerAngle = lerp(car.steerAngle, 0, clamp(dt * 6, 0, 1));
        car.speed = lerp(car.speed, 0, clamp(dt * 10, 0, 1));
        if (Math.abs(car.speed) < 0.08) car.speed = 0;
      } else {
        state.autoPark.shifting = false;
        car.steerAngle = lerp(car.steerAngle, rec.steer, clamp(dt * 8, 0, 1));
        car.speed = lerp(car.speed, rec.dir * 2.2, clamp(dt * 4.5, 0, 1));
        car.braking = false;
        car.reversing = rec.dir < 0;

        const nextYaw = car.yaw + (car.speed / CAR_SPECS.wheelbase) * Math.tan(car.steerAngle) * dt;
        const nextX = car.x - Math.sin(nextYaw) * car.speed * dt;
        const nextZ = car.z - Math.cos(nextYaw) * car.speed * dt;
        const escProbe = probeArcClearance(car.x, car.z, car.yaw, car.steerAngle, rec.dir, 0.95, 0.35);
        const hit = findCollision(nextX, nextZ, nextYaw);

        if ((hit && !(hit.isGate && state.gateOpen)) || (escProbe.hit && escProbe.clearDist < 0.75 && rec.moved >= 0.45)) {
          // اكتملت مساحة التراجع الآمنة أو وصلنا لحافة العائق المقابل → نعيد حساب المسار نحو الموقف
          car.speed = 0;
          rec.active = false;
          state.autoPark.waypoints = buildAutoParkWaypoints(bay.id);
          state.autoPark.wpIndex = 0;
        } else {
          car.x = nextX;
          car.z = nextZ;
          car.yaw = nextYaw;
          car.wheelSpin -= (car.speed * dt) / CAR_SPECS.wheelRadius;
          rec.timer += dt;
          rec.moved += Math.abs(car.speed) * dt;
          if (rec.moved >= 2.8 || rec.timer >= 1.55) {
            rec.active = false;
            state.autoPark.waypoints = buildAutoParkWaypoints(bay.id);
            state.autoPark.wpIndex = 0;
          }
        }
      }
    } else {
      const wp = state.autoPark.waypoints[state.autoPark.wpIndex];
      const isReverse = wp.gear === "R";
      const dx = wp.x - car.x;
      const dz = wp.z - car.z;
      const dist = Math.hypot(dx, dz);
      const isFinalWp = state.autoPark.wpIndex === state.autoPark.waypoints.length - 1;
      const desiredTravelAngle = Math.atan2(-dx, -dz);
      const reachRadius = isReverse ? 1.15 : 1.55;
      // حماية ضد الدوران المتكرر حول نقطة وسيطة قريبة جدًا من جانب السيارة
      const passedMidWp =
        !isFinalWp &&
        !isReverse &&
        dist < 4.8 &&
        Math.abs(shortestAngleDiff(car.yaw, desiredTravelAngle)) > 1.25;

      // الانتظار قليلًا أمام البوابة حتى تفتح بدرجة آمنة
      const waitingForGate = car.z > LOT.gateZ + 0.5 && car.z < LOT.gateZ + 4.2 && state.gateAngle < 1.0;

      // وقفة فرملة ناعمة عند التبديل بين غيار الرجوع (R) وغيار القيادة (D)
      const needsShiftPause = (isReverse && car.speed > 0.15) || (!isReverse && car.speed < -0.15);

      if (waitingForGate) {
        brakeHeld = true;
        car.braking = true;
        car.speed = lerp(car.speed, 0, clamp(dt * 8, 0, 1));
      } else if (needsShiftPause) {
        state.autoPark.shifting = true;
        car.braking = true;
        car.reversing = false;
        car.steerAngle = lerp(car.steerAngle, 0, clamp(dt * 6, 0, 1));
        car.speed = lerp(car.speed, 0, clamp(dt * 9, 0, 1));
        if (Math.abs(car.speed) < 0.08) car.speed = 0;
      } else if (!isFinalWp && (dist < reachRadius || passedMidWp)) {
        state.autoPark.shifting = false;
        state.autoPark.wpIndex += 1;
      } else if (isFinalWp && dist < 0.24) {
        // الوصول النهائي وتثبيت السيارة بدقة داخل الموقف
        car.x = lerp(car.x, bay.x, 0.65);
        car.z = lerp(car.z, bay.z, 0.65);
        car.yaw = bay.heading;
        car.speed = 0;
        car.steerAngle = lerp(car.steerAngle, 0, 0.6);
        car.braking = true;
        car.reversing = false;
        state.autoPark.active = false;
        state.autoPark.shifting = false;
        state.autoPark.recovery = { active: false, dir: -1, steer: 0, timer: 0, moved: 0, attempts: 0 };
        state.parkedBayId = bay.id;
        state.wasParked = true;
        soundEngine.playParkSuccess();
        syncHUDButtons();
        showToast(`Parked Successfully in Bay ${bay.id}! ✓`, "success", 3600);
      } else {
        state.autoPark.shifting = false;

        if (isReverse) {
          const rearErr = shortestAngleDiff(car.yaw + Math.PI, desiredTravelAngle);
          const targetSteer = clamp(-rearErr * 1.9, -CAR_SPECS.maxSteer, CAR_SPECS.maxSteer);
          car.steerAngle = lerp(car.steerAngle, targetSteer, clamp(dt * 7.5, 0, 1));

          let targetSpeed = -clamp(dist * 1.3, 1.4, 3.2);
          if (Math.abs(rearErr) > 0.65) targetSpeed = Math.max(targetSpeed, -1.8);
          car.speed = lerp(car.speed, targetSpeed, clamp(dt * 3.8, 0, 1));
          car.braking = false;
          car.reversing = true;
        } else {
          let desiredHeading = desiredTravelAngle;
          if (isFinalWp && dist < 2.2) {
            const blend = clamp((2.2 - dist) / 2.2, 0, 0.65);
            desiredHeading = desiredHeading + shortestAngleDiff(desiredHeading, bay.heading) * blend;
          }
          const angleErr = shortestAngleDiff(car.yaw, desiredHeading);
          const targetSteer = clamp(angleErr * 1.9, -CAR_SPECS.maxSteer, CAR_SPECS.maxSteer);
          car.steerAngle = lerp(car.steerAngle, targetSteer, clamp(dt * 7.5, 0, 1));

          let targetSpeed = isFinalWp ? clamp(dist * 1.45, 0.75, 3.6) : 4.2;
          if (Math.abs(angleErr) > 0.65) targetSpeed = Math.min(targetSpeed, 1.9);
          car.speed = lerp(car.speed, targetSpeed, clamp(dt * 3.5, 0, 1));
          car.braking = isFinalWp && dist < 1.3;
          car.reversing = false;
        }

        // تحديث الموضع والاتجاه (نموذج الدراجة Bicycle Model) مع استشعار استباقي للعوائق!
        const nextYaw = car.yaw + (car.speed / CAR_SPECS.wheelbase) * Math.tan(car.steerAngle) * dt;
        const nextX = car.x - Math.sin(nextYaw) * car.speed * dt;
        const nextZ = car.z - Math.cos(nextYaw) * car.speed * dt;

        const skipFinalProbe = isFinalWp && dist < 1.2;
        const look = skipFinalProbe
          ? { hit: null, clearDist: 2.0 }
          : probeArcClearance(car.x, car.z, car.yaw, car.steerAngle, isReverse ? -1 : 1, isReverse ? 1.15 : 1.55, 0.35);
        const hit = findCollision(nextX, nextZ, nextYaw);
        const blockedHit = (hit && !hit.isGate) || (look.hit && !look.hit.isGate);

        if (blockedHit) {
          if (rec && rec.attempts < 7) {
            // تفعيل مناورة الاستعادة التلقائية: رجوع للخلف (أو تقدم لو كانت راجعة) لإفساح مجال دوران
            const escapeDir = isReverse ? 1 : -1;
            const angleToWp = shortestAngleDiff(car.yaw, desiredTravelAngle);
            const escapeSteerSign = isReverse ? (angleToWp >= 0 ? 1 : -1) : (angleToWp >= 0 ? -1 : 1);
            const esc = pickBestEscapeArc(car, escapeDir, escapeSteerSign);
            rec.attempts += 1;
            rec.active = true;
            rec.dir = escapeDir;
            rec.steer = esc.steer;
            rec.timer = 0;
            rec.moved = 0;
            car.speed = 0;
            car.braking = true;
            if (rec.attempts === 1) {
              showToast("Reversing for turn space...", "info", 1800);
            }
          } else {
            soundEngine.playCollision(clamp(Math.abs(car.speed) / 4.5, 0.45, 1.0));
            car.speed = 0;
            state.collisionTimer = 1.2;
            state.collisionText = (hit && hit.name) || (look.hit && look.hit.name) || "Obstacle";
            stopAutoPark(true);
            showToast(`Auto-Park stopped near ${state.collisionText}`, "warning", 2400);
          }
        } else {
          car.x = nextX;
          car.z = nextZ;
          car.yaw = nextYaw;
          car.wheelSpin -= (car.speed * dt) / CAR_SPECS.wheelRadius;
        }
      }
    }
  } else {
    // قيادة يدوية كاملة بواسطة الدركسيون والدواسات وناقل الحركة (D/R) أو لوحة المفاتيح
    const wantsThrottle = state.input.forward || state.input.backward || state.input.gas;
    if (state.engineOn) {
      if (state.input.forward) {
        throttle += 1;
        state.driveGear = "D";
      }
      if (state.input.backward) {
        throttle -= 1;
        if (state.car.speed < -0.1) state.driveGear = "R";
      }
      if (state.input.gas) {
        throttle += state.driveGear === "R" ? -1 : 1;
      }
    } else if (wantsThrottle && Math.abs(car.speed) < 0.25 && state.elapsed - state.lastGateWarnTime > 2.2) {
      state.lastGateWarnTime = state.elapsed;
      showToast("Engine is OFF — press Power (E) to start!", "warning", 2000);
    }

    if (state.input.wheelSteer !== null) {
      steerInput = state.input.wheelSteer;
    } else {
      if (state.input.left) steerInput += 1;
      if (state.input.right) steerInput -= 1;
    }
    brakeHeld = state.input.brake;

    // تنعيم زاوية التفاف العجلات الأمامية
    const targetSteer = steerInput * CAR_SPECS.maxSteer;
    car.steerAngle = lerp(car.steerAngle, targetSteer, clamp(dt * (steerInput !== 0 ? 8.5 : 7.0), 0, 1));

    // تسارع، كبح، واحتكاك طبيعي
    const prevSpeed = car.speed;
    if (brakeHeld) {
      if (Math.abs(car.speed) < 0.25) car.speed = 0;
      else car.speed -= Math.sign(car.speed) * 14.0 * dt;
    } else if (throttle > 0) {
      const gAccel = car.speed < 0 ? 13.0 : (GEAR_ACCEL[clamp(car.gearNum, 1, 5)] * (car.shiftCutTimer > 0 ? 0.25 : 1.0));
      car.speed = clamp(car.speed + gAccel * dt, CAR_SPECS.maxReverse, CAR_SPECS.maxSpeed);
    } else if (throttle < 0) {
      car.speed = clamp(car.speed - (car.speed > 0 ? 13.0 : 4.8) * dt, CAR_SPECS.maxReverse, CAR_SPECS.maxSpeed);
    } else {
      // احتكاك طبيعي يُبطئ السيارة تدريجيًا عند رفع القدم عن البنزين
      const drag = 4.2 * dt;
      if (Math.abs(car.speed) <= drag) car.speed = 0;
      else car.speed -= Math.sign(car.speed) * drag;
    }

    car.braking = brakeHeld || (throttle < 0 && prevSpeed > 0.2) || (throttle > 0 && prevSpeed < -0.2);
    car.reversing = car.speed < -0.15;

    // ميلان خفيف واقعي للهيكل عند التسارع والفرامل والمنعطفات
    const accel = (car.speed - prevSpeed) / Math.max(dt, 0.001);
    car.pitch = lerp(car.pitch, clamp(accel * 0.0065, -0.04, 0.04), clamp(dt * 8, 0, 1));
    car.roll  = lerp(car.roll, clamp(-car.speed * car.steerAngle * 0.009, -0.045, 0.045), clamp(dt * 8, 0, 1));

    if (Math.abs(car.speed) > 0.01) {
      const angularVel = (car.speed / CAR_SPECS.wheelbase) * Math.tan(car.steerAngle);
      const nextYaw = car.yaw + angularVel * dt;
      const nextX = car.x - Math.sin(nextYaw) * car.speed * dt;
      const nextZ = car.z - Math.cos(nextYaw) * car.speed * dt;

      const hit = findCollision(nextX, nextZ, nextYaw);
      if (hit) {
        // رد فعل بسيط عند التصادم ومنع اختراق الجدار أو السيارات
        soundEngine.playCollision(clamp(Math.abs(car.speed) / 5.5, 0.4, 1.0));
        car.speed = -car.speed * 0.12;
        if (Math.abs(car.speed) < 0.2) car.speed = 0;
        state.collisionTimer = 1.0;

        if (hit.isGate) {
          state.collisionText = "Gate Closed";
          if (state.elapsed - state.lastGateWarnTime > 2.2) {
            state.lastGateWarnTime = state.elapsed;
            showToast("Gate is closed — press G or click Open Gate!", "warning", 2400);
          }
        } else {
          state.collisionText = "Collision!";
          if (state.elapsed - state.lastGateWarnTime > 1.8) {
            state.lastGateWarnTime = state.elapsed;
            showToast(`Collision with ${hit.name}!`, "danger", 1800);
          }
        }
      } else {
        car.x = nextX;
        car.z = nextZ;
        car.yaw = nextYaw;
        car.wheelSpin -= (car.speed * dt) / CAR_SPECS.wheelRadius;
      }
    }

    // فحص نجاح الركن في أحد المواقف الفارغة
    const parkedIn = checkParkingSuccess();
    state.parkedBayId = parkedIn;
    if (parkedIn && !state.wasParked) {
      state.wasParked = true;
      soundEngine.playParkSuccess();
      showToast(`Parked Successfully in Bay ${parkedIn}! ✓`, "success", 3400);
    } else if (!parkedIn && Math.abs(car.speed) > 0.5) {
      state.wasParked = false;
    }
  }

  // 3.35) محاكاة الـ RPM ونقلات السرعة الأوتوماتيكية (D1 → D5) مع صوت الموتور
  if (car.shiftCutTimer > 0) car.shiftCutTimer = Math.max(0, car.shiftCutTimer - dt);
  if (car.shiftCooldown > 0) car.shiftCooldown = Math.max(0, car.shiftCooldown - dt);
  if (car.engineStarterTimer > 0) car.engineStarterTimer = Math.max(0, car.engineStarterTimer - dt);

  if (!state.engineOn) {
    car.gearNum = 1;
    car.rpm = lerp(car.rpm, 0, clamp(dt * 4.5, 0, 1));
  } else {
    const absSpd = Math.abs(car.speed);
    if (absSpd < 0.25 || car.speed < -0.15) {
      car.gearNum = 1;
      const revRpm = 850 + clamp(absSpd / Math.abs(CAR_SPECS.maxReverse), 0, 1) * 2600;
      const starterBoost = car.engineStarterTimer > 0 ? 900 : 0;
      car.rpm = lerp(car.rpm, revRpm + starterBoost + (Math.abs(throttle) > 0.05 ? 450 : 0), clamp(dt * 7, 0, 1));
    } else {
      const gIdx = clamp(car.gearNum, 1, 5);
      const lowSpd = GEAR_MAX_SPEEDS[gIdx - 1] * 0.55;
      const highSpd = GEAR_MAX_SPEEDS[gIdx];
      const ratio = clamp((absSpd - lowSpd) / Math.max(highSpd - lowSpd, 0.5), 0, 1);
      const targetRpm = 1100 + ratio * 5800 + (Math.abs(throttle) > 0.05 ? 250 : -150);
      const rpmLerp = car.shiftCutTimer > 0 ? 5.0 : 7.5;
      car.rpm = lerp(car.rpm, clamp(targetRpm, 900, 7100), clamp(dt * rpmLerp, 0, 1));

      // نقلة للأعلى تدريجيًا وبطء واقعي (Upshift) عند ارتفاع الـ RPM
      if (car.gearNum < 5 && car.shiftCooldown <= 0 && car.rpm >= 6400) {
        car.gearNum += 1;
        car.shiftCooldown = 1.15;
        car.shiftCutTimer = 0.28;
        car.rpm = 3400;
        soundEngine.playShiftPop();
      }
      // نقلة للأسفل تدريجيًا (Downshift) عند انخفاض السرعة
      else if (car.gearNum > 1 && car.shiftCooldown <= 0 && absSpd < GEAR_MAX_SPEEDS[car.gearNum - 1] * 0.72) {
        car.gearNum -= 1;
        car.shiftCooldown = 0.85;
        car.rpm = Math.min(5200, car.rpm + 750);
      }
    }
  }

  // 3.4) تحديث أصوات المحرك والتسارع والفرامل لحظيًا
  soundEngine.update(car, state.autoPark.active ? (Math.abs(car.speed) > 0.2 ? 0.6 : 0) : throttle, dt, state.engineOn);

  // 3.5) إغلاق البوابة تلقائيًا بمجرد عبور السيارة بالكامل للجهة المقابلة (دخولًا أو خروجًا)
  if (state.gateOpen) {
    const currentSide = getCarGateSide();
    const finishedEntering = state.gateOpenedFromSide === "outside" && currentSide === "inside";
    const finishedExiting = state.gateOpenedFromSide === "inside" && currentSide === "outside";
    const clearedFromGate =
      state.gateOpenedFromSide === "crossing" &&
      (currentSide === "inside" || currentSide === "outside");

    if (finishedEntering || finishedExiting || clearedFromGate) {
      state.gateOpen = false;
      state.gateOpenedFromSide = null;
      syncHUDButtons();
      showToast("Gate closed automatically", "info", 1600);
    }
  }

  // 4) تحديث موضع الكاميرا حسب الوضع المختار (Orbit / Chase / Top)
  updateCamera(dt);
  updateTelemetryHUD();
}

function updateCamera(dt) {
  const cam = state.cam;
  const car = state.car;
  const smooth = clamp(dt * 6.0, 0, 1);

  let desiredEye;
  let desiredTarget = [car.x, 0.9, car.z];

  const zoomPreset = ZOOM_PRESETS[cam.zoomLevel] || ZOOM_PRESETS[1];

  if (cam.mode === "chase") {
    // كاميرا خلفية قريبة تتأثر بطور الزوم المختار (Close / Medium / Far)
    const dist = zoomPreset.chaseDist;
    const height = zoomPreset.chaseHeight;
    desiredEye = [
      car.x + Math.sin(car.yaw) * dist,
      height,
      car.z + Math.cos(car.yaw) * dist,
    ];
    desiredTarget = [
      car.x - Math.sin(car.yaw) * 3.0,
      1.0,
      car.z - Math.cos(car.yaw) * 3.0,
    ];
  } else if (cam.mode === "top") {
    // كاميرا علوية لمساعدة الركن تتأثر بارتفاع طور الزوم المختار
    desiredTarget = [car.x * 0.45, 0.0, car.z * 0.45 + 1.0];
    desiredEye = [desiredTarget[0], zoomPreset.topHeight, desiredTarget[2] + 3.2];
  } else {
    // كاميرا مدارية حرة حول السيارة
    cam.yaw = lerp(cam.yaw, cam.targetYaw, clamp(dt * 8.5, 0, 1));
    cam.pitch = lerp(cam.pitch, cam.targetPitch, clamp(dt * 8.5, 0, 1));
    cam.distance = lerp(cam.distance, cam.targetDistance, clamp(dt * 8.5, 0, 1));

    const horiz = Math.cos(cam.pitch) * cam.distance;
    desiredEye = [
      car.x + Math.sin(cam.yaw) * horiz,
      Math.max(1.2, Math.sin(cam.pitch) * cam.distance + 1.0),
      car.z + Math.cos(cam.yaw) * horiz,
    ];
  }

  for (let i = 0; i < 3; i++) {
    cam.eye[i] = lerp(cam.eye[i], desiredEye[i], smooth);
    cam.target[i] = lerp(cam.target[i], desiredTarget[i], smooth);
  }
}
