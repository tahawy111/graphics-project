"use strict";

// =========================================================================
// 12. دوال الرسم ثلاثي الأبعاد (السيارات، الموقف، البوابة، البيئة)
// =========================================================================

/** ترسم عجلة سيارة دائرية (إطار + جنط معدني + عارضتان متعامدتان لبيان الدوران). */
function drawWheel(wheelMat) {
  const r = CAR_SPECS.wheelRadius;
  const w = CAR_SPECS.wheelWidth;

  // الإطار المطاطي الأسود
  let tireMat = mat4Scale(wheelMat, w, r * 2, r * 2);
  drawCyl(tireMat, [0.10, 0.11, 0.13]);

  // الجنط المعدني اللامع
  let rimMat = mat4Scale(wheelMat, w + 0.03, r * 1.18, r * 1.18);
  drawCyl(rimMat, [0.76, 0.80, 0.86]);

  // عارضتان متعامدتان لتوضيح حركة دوران العجلة بوضوح أثناء القيادة
  drawCube(wheelMat, 0, 0, 0, w + 0.055, r * 1.02, 0.06, [0.22, 0.26, 0.32]);
  drawCube(wheelMat, 0, 0, 0, w + 0.055, 0.06, r * 1.02, [0.22, 0.26, 0.32]);
}

/**
 * ترسم سيارة ثلاثية الأبعاد كاملة باستخدام التحويلات الهرمية (Hierarchical Transforms):
 * Root (الموضع + الاتجاه + التحجيم الكلي)
 *  ├── ظل التلامس على الأرض
 *  ├── الهيكل والزجاج والمصابيح (مع تحجيم Body وميلان خفيف)
 *  └── العجلات الأربع (مع التفاف الأمامية steerAngle ودوران الأربع wheelSpin)
 */
function drawCar(opts) {
  const {
    x, z, yaw,
    color = [0.15, 0.39, 0.92],
    style = "sedan",
    steerAngle = 0,
    wheelSpin = 0,
    wholeScale = 1,
    bodyScale = 1,
    wheelsScale = 1,
    lightsOn = false,
    braking = false,
    reversing = false,
    pitch = 0,
    roll = 0,
    isPlayer = false,
    plateId = "player",
  } = opts;

  /** ترسم لوحة الأرقام المصرية الأمامية والخلفية ملاصقة تمامًا للصدام. */
  const drawPlates = (carMat, rearY, rearZ, frontY, frontZ) => {
    const plateTex = procTex.plates && procTex.plates[plateId];
    if (!plateTex) return;
    const plateEm = state.nightFactor > 0.25 ? [0.18 * state.nightFactor, 0.18 * state.nightFactor, 0.16 * state.nightFactor] : BLACK;

    // اللوحة الخلفية (الوجه +Z مواجه للكاميرا الخلفية)
    let rm = mat4Translate(carMat, 0, rearY, rearZ);
    rm = mat4Scale(rm, 0.50, 0.17, 0.025);
    drawMesh(cubeGeo, rm, WHITE, plateEm, 1.0, { tex: plateTex, gloss: 0.25 });

    // اللوحة الأمامية (تُلف 180 درجة حول Y حتى يُقرأ النص بشكل سليم من الأمام)
    let fm = mat4Translate(carMat, 0, frontY, frontZ);
    fm = mat4RotateY(fm, Math.PI);
    fm = mat4Scale(fm, 0.50, 0.17, 0.025);
    drawMesh(cubeGeo, fm, WHITE, plateEm, 1.0, { tex: plateTex, gloss: 0.25 });
  };

  /** ترسم شكلًا بيضاويًا ناعمًا باستخدام الكرة الملساء (sphereGeo) لتشكيل أجزاء جسم السائق العضوية. */
  const drawSmoothEllipsoid = (parent, tx, ty, tz, sx, sy, sz, color, gloss = 0.12) => {
    let m = mat4Translate(parent, tx, ty, tz);
    m = mat4Scale(m, sx, sy, sz);
    drawMesh(sphereGeo, m, color, BLACK, 1.0, { gloss });
  };

  /** ترسم طرفًا أسطوانيًا مستدقًا موجّهًا بدقة بين نقطتين ثلاثيتي الأبعاد (مثل الذراع والساعد والرقبة وحزام الأمان). */
  const drawLimbSegment = (parent, x1, y1, z1, x2, y2, z2, rBase, color, gloss = 0.15) => {
    const dx = x2 - x1, dy = y2 - y1, dz = z2 - z1;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return;
    const yx = dx / len, yy = dy / len, yz = dz / len;
    const rx = Math.abs(yy) > 0.9 ? 1 : 0;
    const ry = Math.abs(yy) > 0.9 ? 0 : 1;
    let xx = ry * yz;
    let xy = -rx * yz;
    let xz = rx * yy - ry * yx;
    const xLen = Math.hypot(xx, xy, xz) || 1;
    xx /= xLen; xy /= xLen; xz /= xLen;
    const zx = xy * yz - xz * yy;
    const zy = xz * yx - xx * yz;
    const zz = xx * yy - xy * yx;
    const d = rBase * 2;
    const seg = new Float32Array([
      xx * d,   xy * d,   xz * d,   0,
      yx * len, yy * len, yz * len, 0,
      zx * d,   zy * d,   zz * d,   0,
      x1,       y1,       z1,       1,
    ]);
    drawMesh(taperPoleGeo, mat4Multiply(parent, seg), color, BLACK, 1.0, { gloss });
  };

  /** ترسم سائقًا ثلاثي الأبعاد منحوتًا بأشكال ناعمة ومتناسبة يلف رأسه وذراعيه مع اتجاه التوجيه. */
  const drawDriver = (driverRoot, steer) => {
    const skinCol   = [0.85, 0.65, 0.51];
    const hairCol   = [0.10, 0.08, 0.06];
    const beardCol  = [0.22, 0.16, 0.12];
    const jacketCol = [0.12, 0.15, 0.21];
    const collarCol = [0.08, 0.10, 0.14];
    const shirtCol  = [0.90, 0.91, 0.93];
    const beltCol   = [0.09, 0.09, 0.11];
    const lensCol   = [0.04, 0.06, 0.09];
    const chromeCol = [0.80, 0.83, 0.88];
    const pantsCol  = [0.14, 0.17, 0.24];
    const shoeCol   = [0.08, 0.09, 0.11];

    // الجزء السفلي الجالس على المقعد (الحوض، الفخذان، الركبتان، الساقان، والحذاء) بدون إمالة الظهر
    drawSmoothEllipsoid(driverRoot, 0, -0.17, 0.00, 0.34, 0.17, 0.24, pantsCol, 0.08);
    // الفخذان الممتدان للأمام فوق وسادة المقعد
    drawLimbSegment(driverRoot, -0.105, -0.18, -0.02, -0.125, -0.14, -0.36, 0.082, pantsCol, 0.08);
    drawLimbSegment(driverRoot,  0.105, -0.18, -0.02,  0.125, -0.14, -0.36, 0.082, pantsCol, 0.08);
    // الركبتان المستديرتان
    drawSmoothEllipsoid(driverRoot, -0.125, -0.14, -0.36, 0.135, 0.135, 0.135, pantsCol, 0.08);
    drawSmoothEllipsoid(driverRoot,  0.125, -0.14, -0.36, 0.135, 0.135, 0.135, pantsCol, 0.08);
    // الساقان المنحنيتان نحو الدواسات (تبقيا فوق أرضية المقصورة حتى في NSX-R المنخفضة)
    drawLimbSegment(driverRoot, -0.125, -0.14, -0.36, -0.125, -0.35, -0.49, 0.062, pantsCol, 0.08);
    drawLimbSegment(driverRoot,  0.125, -0.14, -0.36,  0.105, -0.35, -0.51, 0.062, pantsCol, 0.08);
    // الحذاءان الرياضيان الداكنان
    drawSmoothEllipsoid(driverRoot, -0.125, -0.37, -0.53, 0.095, 0.075, 0.16, shoeCol, 0.18);
    drawSmoothEllipsoid(driverRoot,  0.105, -0.37, -0.55, 0.095, 0.075, 0.16, shoeCol, 0.18);

    // إمالة خفيفة للظهر نحو الخلف لوضعية جلوس طبيعية ومريحة على المقعد
    const torsoRoot = mat4RotateX(driverRoot, 0.14);

    // الجذع المنحوت (جاكيت جلد داكن فوق تيشيرت أبيض) وأكتاف متناسقة مدمجة بالجسم
    drawSmoothEllipsoid(torsoRoot, 0, 0.01, 0.01, 0.36, 0.42, 0.23, jacketCol, 0.34);
    drawSmoothEllipsoid(torsoRoot, 0, 0.085, -0.010, 0.34, 0.22, 0.21, jacketCol, 0.34);
    drawSmoothEllipsoid(torsoRoot, 0, 0.132, -0.068, 0.108, 0.098, 0.065, shirtCol, 0.05);
    drawSmoothEllipsoid(torsoRoot, 0, 0.195, 0.022, 0.21, 0.072, 0.18, collarCol, 0.38);
    drawSmoothEllipsoid(torsoRoot, -0.175, 0.112, 0.0, 0.138, 0.132, 0.140, jacketCol, 0.34);
    drawSmoothEllipsoid(torsoRoot,  0.175, 0.112, 0.0, 0.138, 0.132, 0.140, jacketCol, 0.34);

    // حزام الأمان القطري الممتد من الكتف الأيسر إلى الخصر الأيمن
    drawLimbSegment(torsoRoot, -0.13, 0.185, -0.082, 0.14, -0.13, -0.10, 0.019, beltCol, 0.14);

    // الرقبة الأسطوانية الناعمة
    drawLimbSegment(torsoRoot, 0, 0.17, -0.01, 0, 0.30, -0.02, 0.054, skinCol, 0.12);

    // الرأس المنحوت مع تعويض إمالة الظهر والتفاف طبيعي نحو اتجاه الانعطاف
    let headMat = mat4Translate(torsoRoot, 0, 0.34, -0.02);
    headMat = mat4RotateX(headMat, -0.10);
    headMat = mat4RotateY(headMat, steer * 0.45);
    headMat = mat4RotateZ(headMat, steer * 0.08);

    // الجمجمة البيضاوية والفك السفلي والذقن الطبيعي
    drawSmoothEllipsoid(headMat, 0, 0.016, 0.005, 0.182, 0.218, 0.200, skinCol, 0.12);
    drawSmoothEllipsoid(headMat, 0, -0.054, -0.015, 0.146, 0.118, 0.162, skinCol, 0.12);
    // تحديد لحية خفيفة ومهذبة أسفل الذقن فقط (بدون تغطية الفم أو الخدين بشكل مبالغ فيه)
    drawSmoothEllipsoid(headMat, 0, -0.079, -0.024, 0.134, 0.064, 0.142, beardCol, 0.06);
    drawSmoothEllipsoid(headMat, 0, -0.044, -0.088, 0.046, 0.012, 0.018, beardCol, 0.06);
    // الأنف والأذنان
    drawSmoothEllipsoid(headMat, 0, -0.012, -0.095, 0.030, 0.044, 0.042, skinCol, 0.12);
    drawSmoothEllipsoid(headMat, -0.090, 0.008, 0.010, 0.026, 0.056, 0.040, skinCol, 0.12);
    drawSmoothEllipsoid(headMat,  0.090, 0.008, 0.010, 0.026, 0.056, 0.040, skinCol, 0.12);

    // قصة شعر عصرية متعددة الطبقات تغطي أعلى وخلف الرأس وجانبيه بسلاسة
    drawSmoothEllipsoid(headMat, 0, 0.064, 0.016, 0.194, 0.144, 0.212, hairCol, 0.22);
    drawSmoothEllipsoid(headMat, 0, 0.005, 0.070, 0.170, 0.136, 0.092, hairCol, 0.22);
    drawSmoothEllipsoid(headMat, -0.084, 0.032, 0.020, 0.030, 0.090, 0.074, hairCol, 0.22);
    drawSmoothEllipsoid(headMat,  0.084, 0.032, 0.020, 0.030, 0.090, 0.074, hairCol, 0.22);
    drawSmoothEllipsoid(headMat, 0, 0.096, -0.048, 0.150, 0.066, 0.112, hairCol, 0.24);

    // نظارة شمسية Aviator ملاصقة للوجه بعدسات لامعة وجسر كروم رفيع بدون بروز جانبي
    drawSmoothEllipsoid(headMat, -0.036, 0.014, -0.090, 0.052, 0.040, 0.024, lensCol, 0.95);
    drawSmoothEllipsoid(headMat,  0.036, 0.014, -0.090, 0.052, 0.040, 0.024, lensCol, 0.95);
    drawSmoothEllipsoid(headMat, 0, 0.026, -0.096, 0.098, 0.007, 0.010, chromeCol, 0.95);
    drawSmoothEllipsoid(headMat, 0, 0.016, -0.098, 0.022, 0.007, 0.010, chromeCol, 0.95);
    drawLimbSegment(headMat, -0.060, 0.018, -0.086, -0.086, 0.016, 0.012, 0.0035, chromeCol, 0.95);
    drawLimbSegment(headMat,  0.060, 0.018, -0.086,  0.086, 0.016, 0.012, 0.0035, chromeCol, 0.95);

    // الذراعان المنثنيتان عند المرفقين نحو المقود وتتحركان بسلاسة مع الدركسيون
    const lift = clamp(steer * 0.065, -0.06, 0.06);
    const shiftX = -steer * 0.025;
    const drawArm = (side, handLift) => {
      const sx = side * 0.175, sy = 0.11,   sz = 0.0;
      const ex = side * 0.215, ey = -0.025, ez = -0.17;
      const hx = side * 0.145 + shiftX, hy = 0.045 + handLift, hz = -0.345;
      drawLimbSegment(torsoRoot, sx, sy, sz, ex, ey, ez, 0.054, jacketCol, 0.34);
      drawSmoothEllipsoid(torsoRoot, ex, ey, ez, 0.100, 0.100, 0.100, jacketCol, 0.34);
      drawLimbSegment(torsoRoot, ex, ey, ez, hx, hy, hz, 0.044, jacketCol, 0.34);
      drawSmoothEllipsoid(torsoRoot, hx, hy, hz, 0.070, 0.066, 0.086, skinCol, 0.12);
      // ساعة معصم معدنية على اليد اليسرى
      if (side < 0) {
        const wx = lerp(ex, hx, 0.80);
        const wy = lerp(ey, hy, 0.80);
        const wz = lerp(ez, hz, 0.80);
        drawSmoothEllipsoid(torsoRoot, wx, wy, wz, 0.068, 0.060, 0.030, chromeCol, 0.95);
      }
    };
    drawArm(-1,  lift);
    drawArm( 1, -lift);
  };

  // 1) مصفوفة الأصل (Root Matrix) للسيارة كاملة
  let root = mat4Identity();
  root = mat4Translate(root, x, 0, z);
  root = mat4RotateY(root, yaw);
  root = mat4Scale(root, wholeScale, wholeScale, wholeScale);

  // ظل تلامس خفيف وضيق أسفل السيارة + الإسقاط الواقعي ثلاثي الأبعاد للظل يتم عبر مصفوفة الظل و Stencil Buffer
  let aoMat = mat4Translate(root, 0, 0.014, 0);
  aoMat = mat4Scale(aoMat, 2.08, 0.003, 4.30);
  gl.depthMask(false);
  gl.enable(gl.CULL_FACE);
  gl.cullFace(gl.BACK);
  drawMesh(cubeGeo, aoMat, [0.02, 0.03, 0.04], BLACK, lerp(0.42, 0.20, state.nightFactor), { tex: procTex.carShadowTex, gloss: 0.0 });
  gl.disable(gl.CULL_FACE);
  gl.depthMask(true);

  // 1.4) اختيار الموديل الفعلي لهذه السيارة (من الكتالوج: حديثة أو كلاسيكية)
  const desiredKey = isPlayer ? state.playerCarModel : style;
  const catalogCfg = CAR_CATALOG[desiredKey] || CAR_CATALOG.sedan;
  const activeModel = loadedCarModels[catalogCfg.embedKey] || loadedCarModels.realisticSedan;
  const isRealSedan = activeModel && activeModel === loadedCarModels.realisticSedan;

  // 1.5) رسم السيدان الواقعية متعددة الخامات أو أي سيارة من الكتالوج (G63, SU7, Camaro 70, NSX 92)
  if (activeModel) {
    const b = activeModel.bounds;

    // مصفوفة جسم السيارة الموحّدة (تجمع الميلان pitch/roll والتحجيم bodyScale في فضاء السيارة قبل أي RotateY(PI))
    // لضمان بقاء الهيكل والسائق ولوحات الأرقام ولمبات الرجوع ملحومة معًا تمامًا أثناء التسارع والفرامل
    let bodyRoot = mat4RotateX(root, pitch);
    bodyRoot = mat4RotateZ(bodyRoot, roll);
    bodyRoot = mat4Scale(bodyRoot, bodyScale, bodyScale, bodyScale);

    // إحداثيات دقيقة لمكان تثبيت اللوحة الأمامية والخلفية على صدام كل سيارة (مقاسة من ملفات GLB)
    const PLATE_POS = {
      sedan:    { rearY: 0.56, rearZ: 2.15,  frontY: 0.36, frontZ: -2.145 },
      g63:      { rearY: 0.62, rearZ: 2.21,  frontY: 0.44, frontZ: -2.21  },
      su7:      { rearY: 0.52, rearZ: 2.19,  frontY: 0.36, frontZ: -2.19  },
      camaro70: { rearY: 0.48, rearZ: 2.18,  frontY: 0.36, frontZ: -2.17  },
      nsx92:    { rearY: 0.46, rearZ: 2.13,  frontY: 0.32, frontZ: -2.13  },
    };
    const plateCfg = PLATE_POS[desiredKey] || PLATE_POS.sedan;
    const rearPlateZ = plateCfg.rearZ;
    const frontPlateZ = plateCfg.frontZ;
    const rearPlateY = plateCfg.rearY;
    const frontPlateY = plateCfg.frontY;

    let modelRoot;
    if (isRealSedan) {
      const s = CAR_MODEL_SCALES.realisticSedan;
      modelRoot = mat4RotateY(root, Math.PI);
      modelRoot = mat4Scale(modelRoot, s, s, s);
    } else {
      // تطبيع تلقائي لأبعاد أي موديل مباشرةً داخل bodyRoot حتى يميل بنفس اتجاه اللوحات والسائق بالضبط
      const maxLen = Math.max(b.size[0], b.size[2]) || 1;
      const widthAxis = b.size[0] <= b.size[2] ? b.size[0] : b.size[2];
      let s = catalogCfg.targetLen / maxLen;
      if (widthAxis * s > 2.02) s = 2.02 / widthAxis;
      modelRoot = mat4RotateY(bodyRoot, catalogCfg.yawOffset);
      modelRoot = mat4Scale(modelRoot, s, s, s);
      modelRoot = mat4Translate(modelRoot, -b.center[0], -b.min[1], -b.center[2]);
    }

    let opaqueQueue;
    let glassQueue;
    const cached = !isPlayer ? staticCarCache.get(plateId) : null;

    if (cached && cached.model === activeModel) {
      // إعادة استخدام مصفوفات السيارات المركونة الثابتة بدون إعادة حساب 682 عقدة كل إطار!
      opaqueQueue = cached.opaqueQueue;
      glassQueue = cached.glassQueue;
    } else {
      opaqueQueue = [];
      glassQueue = [];

      const collectNode = (nodeIdx, parentMat, childSpinAngle = 0) => {
        const node = activeModel.nodes[nodeIdx];
        if (!node) return;
        const name = node.name || "";
        const isFrontWheel = isRealSedan
          ? (name === "Wheel_LF" || name === "Wheel_RF")
          : (name === "3DWheel Front L" || name === "3DWheel Front R" ||
             name === "z28:Ani_Wheel_FL66" || name === "z28:Ani_Disc_Scale_FR11" ||
             name === "untitled:Ani_Wheel_FL138" || name === "untitled:Ani_Disc_Scale_FR8");
        const isRearWheel = isRealSedan
          ? (name === "Wheel_LR" || name === "Wheel_RR")
          : (name === "3DWheel Rear L" || name === "3DWheel Rear R" ||
             name === "z28:Ani_Disc_Scale_BL11" || name === "z28:Ani_Disc_Scale_BR11" ||
             name === "untitled:Ani_Wheel_BL150" || name === "untitled:Ani_Wheel_BR146");
        const isAnyWheel = isFrontWheel || isRearWheel;
        const isBodyRig = isRealSedan && name === "car.Body_119";

        let m = parentMat;
        if (childSpinAngle !== 0 && !/SM_Brake_/i.test(name)) {
          m = mat4RotateX(m, childSpinAngle);
        }
        if (node.matrix) {
          m = mat4Multiply(m, node.matrix);
        } else {
          if (node.translation) m = mat4Translate(m, node.translation[0], node.translation[1], node.translation[2]);
          if (node.rotation) m = mat4Multiply(m, mat4FromQuat(node.rotation));
          if (node.scale) m = mat4Scale(m, node.scale[0], node.scale[1], node.scale[2]);
        }

        let nextChildSpinAngle = 0;
        if (isAnyWheel) {
          if (isFrontWheel) m = mat4RotateY(m, steerAngle);
          m = mat4Scale(m, wheelsScale, wheelsScale, wheelsScale);
          if (name.startsWith("3DWheel ")) {
            // في SU7 و G63: الكليبر (SM_Brake_) طفل مباشر للعجلة، فنُدوّر الإطار والجنط والديسك قبل مصفوفة الطفل (حول محور العجلة) مع مراعاة انعكاس جهة اليمين!
            const flippedX = node.matrix && node.matrix[0] < 0;
            nextChildSpinAngle = flippedX ? wheelSpin : -wheelSpin;
          } else {
            m = mat4RotateX(m, -wheelSpin);
          }
        } else if (isBodyRig) {
          m = mat4RotateX(m, -pitch);
          m = mat4RotateZ(m, -roll);
          m = mat4Scale(m, bodyScale, bodyScale, bodyScale);
        }

        if (typeof node.mesh === "number") {
          for (const prim of activeModel.meshes[node.mesh]) {
            const mat = prim.matIdx >= 0 ? activeModel.materials[prim.matIdx] : null;
            if (mat && mat.alphaMode === "BLEND") {
              glassQueue.push({ prim, m, mat });
            } else {
              opaqueQueue.push({ prim, m, mat });
            }
          }
        }
        if (node.children) {
          for (const childIdx of node.children) collectNode(childIdx, m, nextChildSpinAngle);
        }
      };

      for (const rootIdx of activeModel.sceneRoots) collectNode(rootIdx, modelRoot);

      if (!isPlayer) {
        // ترتيب حسب الخامة لتقليل تبديل الـ Texture داخل كرت الشاشة
        opaqueQueue.sort((a, b) => {
          const ta = a.mat && a.mat.tex ? 1 : 0;
          const tb = b.mat && b.mat.tex ? 1 : 0;
          return ta - tb;
        });
        staticCarCache.set(plateId, { model: activeModel, opaqueQueue, glassQueue });
      }
    }

    // تمريرة الظل ثلاثي الأبعاد المسقط فعليًا (تعمل لسيارة اللاعب دائمًا، وللسيارات القريبة على الكمبيوتر فقط لحفظ أداء التابلت)
    const want3DShadow = isPlayer || (!isTouchDevice && Math.hypot(x - state.cam.eye[0], z - state.cam.eye[2]) < 45);
    if (want3DShadow) {
      gl.enable(gl.STENCIL_TEST);
      gl.stencilFunc(gl.EQUAL, 0, 0xff);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
      gl.depthMask(false);
      const shadowProj = mat4ShadowPlane(SUN_DIR[0], SUN_DIR[1], SUN_DIR[2], 0.017);
      const shadowAlpha = lerp(0.42, 0.16, state.nightFactor);
      for (const item of opaqueQueue) {
        const sm = mat4Multiply(shadowProj, item.m);
        drawMesh(item.prim, sm, [0.02, 0.03, 0.05], BLACK, shadowAlpha, { gloss: 0.0 });
      }
      gl.depthMask(true);
      gl.disable(gl.STENCIL_TEST);
    }

    const paintCol = isPlayer && isRealSedan ? [0.96, 0.97, 0.99] : color;
    const drawItem = ({ prim, m, mat }) => {
      if (!mat) {
        drawMesh(prim, m, paintCol, BLACK, 1.0, { gloss: 0.45 });
        return;
      }
      // طلاء Lava Orange رياضي جذاب لسيارة اللاعب SU7 Max يتناغم مع فراملها الصفراء وسقفها الأسود
      if (isPlayer && desiredKey === "su7" && mat.name === "untitledMAT_CarPaint_SU7_Base1") {
        drawMesh(prim, m, [0.98, 0.30, 0.04], BLACK, 1.0, { gloss: 0.92 });
      } else if (isRealSedan && mat.isPaint) {
        drawMesh(prim, m, paintCol, BLACK, 1.0, { gloss: 0.85 });
      } else if (mat.isRedLight) {
        const em = (isPlayer && braking) ? [1.0, 0.15, 0.08] : ((isPlayer && lightsOn) ? [0.50, 0.05, 0.04] : [0.10, 0.01, 0.01]);
        drawMesh(prim, m, [0.92, 0.08, 0.08], em, mat.alphaMode === "BLEND" ? Math.max(0.75, mat.alpha) : 1.0, { gloss: 0.9 });
      } else if (mat.isHeadlight || /light/i.test(mat.name)) {
        const em = (isPlayer && lightsOn) ? [0.75, 0.72, 0.56] : BLACK;
        drawMesh(prim, m, mat.tex ? WHITE : mat.baseColor, em, mat.alphaMode === "BLEND" ? mat.alpha : 1.0, { tex: mat.tex, gloss: 0.92 });
      } else if (mat.isGlass || /glass|window/i.test(mat.name)) {
        const glassAlpha = isPlayer ? Math.max(0.28, Math.min(0.42, mat.alpha)) : Math.max(0.38, Math.min(0.78, mat.alpha + 0.18));
        drawMesh(prim, m, [0.08, 0.12, 0.18], BLACK, glassAlpha, { gloss: 0.95 });
      } else if (mat.isTire || /tyre|rubber/i.test(mat.name)) {
        drawMesh(prim, m, mat.tex ? WHITE : mat.baseColor, BLACK, 1.0, { tex: mat.tex, gloss: 0.1 });
      } else if (mat.isChrome) {
        drawMesh(prim, m, [0.85, 0.88, 0.92], BLACK, 1.0, { tex: mat.tex, gloss: 0.95 });
      } else if (/paint/i.test(mat.name)) {
        drawMesh(prim, m, mat.tex ? WHITE : mat.baseColor, BLACK, 1.0, { tex: mat.tex, gloss: 0.82 });
      } else {
        drawMesh(prim, m, mat.tex ? WHITE : mat.baseColor, BLACK, mat.alphaMode === "BLEND" ? mat.alpha : 1.0, { tex: mat.tex, gloss: 0.30 });
      }
    };

    // رسم الأجزاء المعتمة أولًا، ثم السائق داخل المقصورة، ثم الزجاج الشفاف، ثم لوحات الأرقام المصرية
    for (const item of opaqueQueue) drawItem(item);

    if (isPlayer) {
      // ضبط موضع وارتفاع مقعد السائق ليناسب كل سيارة (لاحظ أن NSX-R اليابانية مقودها على اليمين RHD)
      const driverSeats = {
        sedan:    { x: -0.36, y: 0.64, z: -0.05 },
        g63:      { x: -0.36, y: 0.88, z: -0.05 },
        su7:      { x: -0.36, y: 0.62, z: -0.05 },
        camaro70: { x: -0.36, y: 0.60, z: -0.05 },
        nsx92:    { x:  0.36, y: 0.56, z: -0.05 },
      };
      const seat = driverSeats[desiredKey] || driverSeats.sedan;
      const driverMat = mat4Translate(bodyRoot, seat.x, seat.y, seat.z);
      drawDriver(driverMat, steerAngle);
    }

    for (const item of glassQueue) drawItem(item);

    // لوحات الأرقام المصرية الأمامية والخلفية (مرتبطة مباشرة بـ bodyRoot لتتحرك وتميل مع الهيكل بدقة)
    drawPlates(bodyRoot, rearPlateY, rearPlateZ, frontPlateY, frontPlateZ);

    // إضاءة الأرضية أمام السيارة ليلًا + لمبة الرجوع للخلف الصغيرة المدمجة في الصدام الخلفي
    if (isPlayer) {
      if (lightsOn && state.nightFactor > 0.15) {
        const beamAlpha = 0.24 * state.nightFactor;
        drawCube(root, -0.60, 0.03, -4.65, 1.08, 0.01, 5.2, [1.0, 0.96, 0.78], [0.48, 0.45, 0.28], beamAlpha);
        drawCube(root,  0.60, 0.03, -4.65, 1.08, 0.01, 5.2, [1.0, 0.96, 0.78], [0.48, 0.45, 0.28], beamAlpha);
      }
      if (reversing) {
        drawCube(bodyRoot, -0.28, rearPlateY + 0.14, rearPlateZ - 0.08, 0.10, 0.05, 0.02, [1.0, 1.0, 1.0], [0.85, 0.88, 0.95]);
        drawCube(bodyRoot,  0.28, rearPlateY + 0.14, rearPlateZ - 0.08, 0.10, 0.05, 0.02, [1.0, 1.0, 1.0], [0.85, 0.88, 0.95]);
      }
    }
    return;
  }

  // 1.6) بديل سريع أثناء تحميل السيدان الكبيرة: مجسمات Kenney GLB الخفيفة
  const modelKey = isPlayer ? "player" : style;
  const glbModel = loadedCarModels[modelKey];
  if (glbModel) {
    const modelScale = CAR_MODEL_SCALES[modelKey] || 1.5;
    // نلف الموديل 180 درجة حول Y لأن واجهة موديلات Kenney تتجه نحو +Z بينما محركنا نحو -Z
    let modelRoot = mat4RotateY(root, Math.PI);
    modelRoot = mat4Scale(modelRoot, modelScale, modelScale, modelScale);

    const renderNode = (nodeIdx, parentMat) => {
      const node = glbModel.nodes[nodeIdx];
      if (!node) return;
      const name = (node.name || "").toLowerCase();
      const isWheel = name.includes("wheel");
      const isFrontWheel = isWheel && name.includes("front");
      const isBody = name === "body";

      let m = parentMat;
      if (node.translation) {
        m = mat4Translate(m, node.translation[0], node.translation[1], node.translation[2]);
      }
      if (node.rotation) {
        m = mat4Multiply(m, mat4FromQuat(node.rotation));
      }
      if (node.scale) {
        m = mat4Scale(m, node.scale[0], node.scale[1], node.scale[2]);
      }

      if (isWheel) {
        if (isFrontWheel) {
          m = mat4RotateY(m, steerAngle);
        }
        // عكس إشارة الدوران لأن جذر الموديل ملفوف 180 درجة حول Y
        m = mat4RotateX(m, -wheelSpin);
        m = mat4Scale(m, wheelsScale, wheelsScale, wheelsScale);
      } else if (isBody) {
        m = mat4RotateX(m, -pitch);
        m = mat4RotateZ(m, -roll);
        m = mat4Scale(m, bodyScale, bodyScale, bodyScale);
      }

      if (typeof node.mesh === "number") {
        const prims = glbModel.meshes[node.mesh];
        const drawOpts = { tex: glbModel.texture, gloss: isWheel ? 0.14 : 0.72 };
        for (const prim of prims) {
          drawMesh(prim, m, WHITE, BLACK, 1.0, drawOpts);
        }
      }
      if (node.children) {
        for (const childIdx of node.children) {
          renderNode(childIdx, m);
        }
      }
    };

    for (const rootIdx of glbModel.sceneRoots) {
      renderNode(rootIdx, modelRoot);
    }

    // المصابيح التفاعلية لسيارة اللاعب (أمامية، فرامل، رجوع للخلف + حزم ضوء ليلًا)
    if (isPlayer) {
      const lightZ = 1.96 * bodyScale;
      const headY = 0.56 * bodyScale;
      const tailY = 0.62 * bodyScale;
      if (lightsOn) {
        const headEm = state.nightFactor > 0.2 ? [0.95, 0.90, 0.65] : [0.42, 0.40, 0.28];
        drawCube(root, -0.62 * bodyScale, headY, -lightZ, 0.30, 0.13, 0.08, [1.0, 0.98, 0.86], headEm);
        drawCube(root,  0.62 * bodyScale, headY, -lightZ, 0.30, 0.13, 0.08, [1.0, 0.98, 0.86], headEm);
        if (state.nightFactor > 0.15) {
          const beamAlpha = 0.22 * state.nightFactor;
          drawCube(root, -0.62, 0.03, -4.45, 1.05, 0.01, 4.9, [1.0, 0.96, 0.78], [0.45, 0.42, 0.26], beamAlpha);
          drawCube(root,  0.62, 0.03, -4.45, 1.05, 0.01, 4.9, [1.0, 0.96, 0.78], [0.45, 0.42, 0.26], beamAlpha);
        }
      }
      if (braking || lightsOn) {
        const tailEm = braking ? [0.98, 0.10, 0.08] : [0.38, 0.04, 0.04];
        const tailCol = braking ? [1.0, 0.20, 0.16] : [0.72, 0.10, 0.10];
        drawCube(root, -0.62 * bodyScale, tailY, lightZ, 0.34, 0.12, 0.08, tailCol, tailEm);
        drawCube(root,  0.62 * bodyScale, tailY, lightZ, 0.34, 0.12, 0.08, tailCol, tailEm);
      }
      if (reversing) {
        drawCube(root, -0.34 * bodyScale, tailY, lightZ + 0.01, 0.16, 0.10, 0.08, [1.0, 1.0, 1.0], [0.80, 0.84, 0.92]);
        drawCube(root,  0.34 * bodyScale, tailY, lightZ + 0.01, 0.16, 0.10, 0.08, [1.0, 1.0, 1.0], [0.80, 0.84, 0.92]);
      }
    }
    return;
  }

  // 2) الشكل البديل الاحتياطي بالمكعبات (يعمل فورًا قبل اكتمال التحميل أو عند فتح file:// مباشرة)
  let body = mat4Translate(root, 0, 0.36, 0);
  body = mat4RotateX(body, pitch);
  body = mat4RotateZ(body, roll);
  body = mat4Scale(body, bodyScale, bodyScale, bodyScale);

  const isSuv = style === "suv";
  const isHatch = style === "hatch";
  const isCoupe = style === "coupe";

  const cabinH = isSuv ? 0.72 : (isCoupe ? 0.50 : 0.60);
  const cabinL = isSuv ? 2.65 : (isHatch ? 2.35 : 1.98);
  const cabinZ = isSuv ? 0.32 : (isHatch ? 0.42 : 0.20);
  const chassisH = isSuv ? 0.66 : 0.54;
  const darkerCol = [color[0] * 0.72, color[1] * 0.72, color[2] * 0.72];
  const glassCol = [0.12, 0.20, 0.30];
  const glassEm = state.nightFactor > 0.3 ? [0.03, 0.05, 0.09] : BLACK;
  const bumperCol = [0.16, 0.18, 0.22];

  // الشاسيه السفلي وقاعدة الهيكل
  drawCube(body, 0, chassisH * 0.5, 0, 1.90, chassisH, 4.22, color);
  // صدام أمامي وخلفي
  drawCube(body, 0, 0.18, -2.14, 1.94, 0.26, 0.18, bumperCol);
  drawCube(body, 0, 0.20,  2.14, 1.94, 0.28, 0.18, bumperCol);
  // شبكة أمامية أنيقة
  drawCube(body, 0, 0.36, -2.12, 0.96, 0.20, 0.08, [0.10, 0.11, 0.13]);
  // عتبات جانبية
  drawCube(body, -0.96, 0.10, 0, 0.06, 0.14, 2.50, darkerCol);
  drawCube(body,  0.96, 0.10, 0, 0.06, 0.14, 2.50, darkerCol);

  // المقصورة العلوية (Cabin)
  drawCube(body, 0, chassisH + cabinH * 0.5, cabinZ, 1.62, cabinH, cabinL, color);
  // السقف العلوي بلون مميز قليلًا
  drawCube(body, 0, chassisH + cabinH + 0.025, cabinZ, 1.54, 0.06, cabinL - 0.18, darkerCol);
  // الزجاج الأمامي والخلفي والجانبي
  drawCube(body, 0, chassisH + cabinH * 0.46, cabinZ - cabinL * 0.5 - 0.01, 1.46, cabinH * 0.72, 0.05, glassCol, glassEm);
  drawCube(body, 0, chassisH + cabinH * 0.46, cabinZ + cabinL * 0.5 + 0.01, 1.44, cabinH * 0.68, 0.05, glassCol, glassEm);
  drawCube(body, -0.82, chassisH + cabinH * 0.46, cabinZ, 0.04, cabinH * 0.65, cabinL * 0.80, glassCol, glassEm);
  drawCube(body,  0.82, chassisH + cabinH * 0.46, cabinZ, 0.04, cabinH * 0.65, cabinL * 0.80, glassCol, glassEm);

  // المرايا الجانبية
  drawCube(body, -0.98, chassisH + 0.12, -0.66, 0.22, 0.12, 0.14, darkerCol);
  drawCube(body,  0.98, chassisH + 0.12, -0.66, 0.22, 0.12, 0.14, darkerCol);

  // لمسة رياضية صغيرة للسيارة اللاعب: شريط سقف خفيف + لوحة رقم أمامية وخلفية
  drawCube(body, 0, 0.20, -2.23, 0.54, 0.14, 0.04, [0.95, 0.96, 0.98]);
  drawCube(body, 0, 0.20,  2.23, 0.54, 0.14, 0.04, [0.95, 0.96, 0.98]);
  if (isPlayer) {
    drawCube(body, 0, chassisH + cabinH + 0.075, cabinZ + 0.15, 0.28, 0.06, 0.50, [0.96, 0.98, 1.0], [0.06, 0.10, 0.18]);
  }

  // المصابيح الأمامية (Headlights)
  const headCol = lightsOn ? [1.0, 0.98, 0.88] : [0.75, 0.78, 0.82];
  const headEm = lightsOn
    ? (state.nightFactor > 0.2 ? [0.95, 0.90, 0.65] : [0.42, 0.40, 0.30])
    : BLACK;
  drawCube(body, -0.66, 0.38, -2.12, 0.34, 0.15, 0.08, headCol, headEm);
  drawCube(body,  0.66, 0.38, -2.12, 0.34, 0.15, 0.08, headCol, headEm);

  // حزمة إضاءة على الأرض أمام السيارة عند تشغيل المصابيح ليلًا
  if (lightsOn && state.nightFactor > 0.15) {
    const beamAlpha = 0.22 * state.nightFactor;
    drawCube(root, -0.66, 0.03, -4.6, 1.05, 0.01, 4.9, [1.0, 0.96, 0.78], [0.45, 0.42, 0.26], beamAlpha);
    drawCube(root,  0.66, 0.03, -4.6, 1.05, 0.01, 4.9, [1.0, 0.96, 0.78], [0.45, 0.42, 0.26], beamAlpha);
  }

  // الأضواء الخلفية وأضواء الفرامل (Taillights & Brake Lights)
  const tailEm = braking ? [0.95, 0.10, 0.08] : (lightsOn ? [0.42, 0.04, 0.04] : BLACK);
  const tailCol = braking ? [1.0, 0.22, 0.18] : [0.68, 0.10, 0.10];
  drawCube(body, -0.66, 0.40, 2.12, 0.36, 0.14, 0.08, tailCol, tailEm);
  drawCube(body,  0.66, 0.40, 2.12, 0.36, 0.14, 0.08, tailCol, tailEm);

  // مصباح الرجوع للخلف الأبيض (Reverse Light)
  if (reversing) {
    drawCube(body, -0.36, 0.40, 2.13, 0.16, 0.11, 0.07, [1.0, 1.0, 1.0], [0.75, 0.78, 0.85]);
    drawCube(body,  0.36, 0.40, 2.13, 0.16, 0.11, 0.07, [1.0, 1.0, 1.0], [0.75, 0.78, 0.85]);
  }

  // 3) العجلات الأربع (أبناء للـ Root مع التفاف أمامي ودوران دوران)
  const wheelPositions = [
    { wx: -0.96, wz: -1.32, isFront: true },
    { wx:  0.96, wz: -1.32, isFront: true },
    { wx: -0.96, wz:  1.32, isFront: false },
    { wx:  0.96, wz:  1.32, isFront: false },
  ];

  for (const wp of wheelPositions) {
    let wm = mat4Translate(root, wp.wx, CAR_SPECS.wheelRadius * wheelsScale, wp.wz);
    if (wp.isFront) {
      wm = mat4RotateY(wm, steerAngle);
    }
    wm = mat4RotateX(wm, wheelSpin);
    wm = mat4Scale(wm, wheelsScale, wheelsScale, wheelsScale);
    drawWheel(wm);
  }
}

/** ترسم أرضية الجراج الخرسانية والمدخل والشارع الرئيسي الممتد (140م × 12.4م). */
function drawGroundAndRoads() {
  const I = mat4Identity();
  const grassCol = [0.32, 0.54, 0.28];
  const sidewalkCol = [0.76, 0.77, 0.75];
  const stripeCol = [0.95, 0.96, 0.98];
  const yellowCol = [0.98, 0.80, 0.12];

  // العشب المحيط الواسع الممتد حتى الأفق
  drawCube(I, 0, -0.10, 14, 520, 0.12, 300, grassCol);

  // أرضية الخرسانة/الأسفلت الرئيسية للجراج
  let lotM = mat4Translate(I, 0, -0.02, 0);
  lotM = mat4Scale(lotM, 31.0, 0.04, 26.0);
  drawMesh(cubeGeo, lotM, [0.82, 0.80, 0.77], BLACK, 1.0, { tex: procTex.asphaltTex, gloss: 0.04 });

  // ممر الدخول الجنوبي العريض الواصل بين البوابة والشارع الرئيسي
  let roadM = mat4Translate(I, 0, -0.019, 17.5);
  roadM = mat4Scale(roadM, 10.4, 0.04, 9.8);
  drawMesh(cubeGeo, roadM, [0.76, 0.74, 0.72], BLACK, 1.0, { tex: procTex.asphaltTex, gloss: 0.04 });

  // رصيف خرساني على جانبي ممر الدخول العريض
  drawCube(I, -5.55, 0.06, 17.2, 0.72, 0.16, 9.6, sidewalkCol);
  drawCube(I,  5.55, 0.06, 17.2, 0.72, 0.16, 9.6, sidewalkCol);

  // خطوط وسط متقطعة صفراء على ممر الدخول
  for (let z = 13.5; z <= 19.6; z += 2.2) {
    drawCube(I, 0, 0.008, z, 0.18, 0.01, 1.1, yellowCol);
  }

  // ممر مشاه (Zebra Crosswalk) عند تقاطع المدخل مع الشارع الرئيسي
  for (let x = -4.2; x <= 4.2; x += 0.84) {
    drawCube(I, x, 0.009, 21.3, 0.44, 0.01, 1.25, stripeCol);
  }

  // === الشارع الرئيسي الواسع والممتد ذو الاتجاهين (City Boulevard: 400م طول × 22.0م عرض) ===
  let aveM = mat4Translate(I, 0, -0.021, 33.0);
  aveM = mat4Scale(aveM, 400.0, 0.04, 22.0);
  drawMesh(cubeGeo, aveM, [0.95, 0.95, 0.97], BLACK, 1.0, { tex: procTex.roadTex, gloss: 0.06 });

  // أرصفة الشارع الرئيسي (مفتوحة عند مدخل الجراج [-5.2, +5.2])
  drawCube(I, -102.6, 0.08, 21.3, 194.8, 0.18, 1.4, sidewalkCol);
  drawCube(I,  102.6, 0.08, 21.3, 194.8, 0.18, 1.4, sidewalkCol);
  drawCube(I,    0.0, 0.08, 44.8, 400.0, 0.18, 1.6, sidewalkCol);

  // خطوط الحافة البيضاء على جانبي الشارع الرئيسي
  drawCube(I, -102.6, 0.007, 22.35, 194.4, 0.01, 0.18, stripeCol);
  drawCube(I,  102.6, 0.007, 22.35, 194.4, 0.01, 0.18, stripeCol);
  drawCube(I,    0.0, 0.007, 43.65, 398.0, 0.01, 0.18, stripeCol);

  // خط المنتصف الأصفر المزدوج الفاصل بين الاتجاهين
  drawCube(I, 0, 0.008, 32.80, 398.0, 0.01, 0.14, yellowCol);
  drawCube(I, 0, 0.008, 33.18, 398.0, 0.01, 0.14, yellowCol);

  // خطوط تقسيم المسارات البيضاء المتقطعة (مع إخفاء الخطوط البعيدة خلف الكاميرا أو خارج الضباب)
  const dashMaxDist = isTouchDevice ? 80 : 115;
  for (let x = -192; x <= 192; x += 6.4) {
    if (!isPointVisible(x, 33.0, 14, dashMaxDist)) continue;
    drawCube(I, x, 0.007, 27.6, 2.8, 0.01, 0.14, stripeCol);
    drawCube(I, x, 0.007, 38.4, 2.8, 0.01, 0.14, stripeCol);
  }

  // خط توقف أبيض أمام البوابة
  drawCube(I, 0, 0.009, 13.0, 6.2, 0.01, 0.30, stripeCol);

  // أسهم توجيهية صفراء واضحة برأس مثلث مائل
  const drawYellowArrow = (ax, az, rotY) => {
    let am = mat4Translate(I, ax, 0.009, az);
    am = mat4RotateY(am, rotY);
    drawCube(am, 0, 0, 0.32, 0.26, 0.01, 1.35, yellowCol);
    let leftWing = mat4Translate(am, -0.26, 0, -0.24);
    leftWing = mat4RotateY(leftWing, -0.68);
    drawCube(leftWing, 0, 0, 0, 0.22, 0.01, 0.82, yellowCol);
    let rightWing = mat4Translate(am, 0.26, 0, -0.24);
    rightWing = mat4RotateY(rightWing, 0.68);
    drawCube(rightWing, 0, 0, 0, 0.22, 0.01, 0.82, yellowCol);
  };
  drawYellowArrow(0, 6.8, 0);
  drawYellowArrow(-2.0, -2.0, 0);
  drawYellowArrow(0, 0.6, 0);
  // أسهم اتجاه السير على الشارع الرئيسي الممتد
  for (const ax of [-135, -70, -16]) drawYellowArrow(ax, 27.6, Math.PI / 2);
  for (const ax of [16, 70, 135]) drawYellowArrow(ax, 38.4, -Math.PI / 2);
}

/** ترسم المواقف الثمانية بخطوطها البيضاء ومصدات العجلات وأعمدة مؤشرات LED. */
function drawParkingBays() {
  const I = mat4Identity();
  const whiteLine = [0.95, 0.96, 0.98];
  const stopperCol = [0.85, 0.72, 0.22];
  const pulse = 0.55 + 0.45 * Math.sin(state.elapsed * 4.0);

  for (const bay of PARKING_BAYS) {
    let m = mat4Translate(I, bay.x, 0, bay.z);
    m = mat4RotateY(m, bay.heading);

    const hw = LOT.bayWidth / 2;
    const hd = LOT.bayDepth / 2;

    const isTarget = !bay.occupied && bay.id === state.targetBayId;
    const isParkedHere = bay.id === state.parkedBayId;

    // تلوين أرضية الموقف الفارغ مع علامة (P) الزرقاء المطبوعة مثل ألعاب الموبايل
    if (isParkedHere) {
      drawCube(m, 0, 0.010, 0, LOT.bayWidth - 0.18, 0.01, LOT.bayDepth - 0.18, [0.14, 0.72, 0.36], [0.06, 0.42, 0.18], 0.58);
    } else if (isTarget) {
      let pFloor = mat4Translate(m, 0, 0.011, 0);
      pFloor = mat4Scale(pFloor, LOT.bayWidth - 0.36, 0.01, LOT.bayWidth - 0.36);
      drawMesh(cubeGeo, pFloor, WHITE, [0.06 * pulse, 0.18 * pulse, 0.42 * pulse], 0.92, { tex: procTex.parkingPTex, gloss: 0.1 });
    } else if (!bay.occupied) {
      let pFloor = mat4Translate(m, 0, 0.009, 0);
      pFloor = mat4Scale(pFloor, LOT.bayWidth - 0.55, 0.01, LOT.bayWidth - 0.55);
      drawMesh(cubeGeo, pFloor, [0.86, 0.90, 0.96], BLACK, 0.72, { tex: procTex.parkingPTex, gloss: 0.05 });
    }

    // خطوط الموقف الثلاثة (الجانبين والخلف)
    drawCube(m, -hw, 0.012, 0, 0.13, 0.01, LOT.bayDepth, whiteLine);
    drawCube(m,  hw, 0.012, 0, 0.13, 0.01, LOT.bayDepth, whiteLine);
    drawCube(m, 0, 0.012, -hd, LOT.bayWidth + 0.13, 0.01, 0.13, whiteLine);

    // مصدّ العجلات الخرساني الأصفر
    drawCube(m, 0, 0.07, -hd + 0.72, 2.0, 0.14, 0.24, stopperCol);

    // عمود إشارة LED أعلى كل موقف: أحمر (مشغول)، أخضر (فارغ)، أزرق (مستهدف)، أخضر مشرق (تم الركن)
    const poleZ = -hd - 0.35;
    drawCube(m, 0, 1.35, poleZ, 0.09, 2.70, 0.09, [0.30, 0.34, 0.40]);
    drawCube(m, 0, 2.68, poleZ + 0.06, 0.42, 0.22, 0.22, [0.16, 0.18, 0.22]);

    let ledCol = [0.14, 0.80, 0.36];
    let ledEm  = [0.08, 0.50, 0.20];
    if (bay.occupied) {
      ledCol = [0.92, 0.20, 0.20];
      ledEm  = [0.65, 0.08, 0.08];
    } else if (isParkedHere) {
      ledCol = [0.22, 0.96, 0.48];
      ledEm  = [0.12, 0.85, 0.32];
    } else if (isTarget) {
      ledCol = [0.30, 0.65, 1.00];
      ledEm  = [0.15 * (0.7 + 0.3 * pulse), 0.45 * (0.7 + 0.3 * pulse), 0.92];
    }
    drawCube(m, 0, 2.68, poleZ + 0.18, 0.26, 0.13, 0.06, ledCol, ledEm);
  }
}

/** ترسم الأسوار المحيطة، كشك الحارس، والبوابة المتحركة. */
function drawWallsBoothAndGate() {
  const I = mat4Identity();
  const wallCol = [0.80, 0.82, 0.85];
  const capCol  = [0.62, 0.66, 0.72];

  // السور الشمالي والغربي والشرقي
  drawCube(I, 0, 0.48, -13.1, 31.6, 0.96, 0.55, wallCol);
  drawCube(I, 0, 1.00, -13.1, 31.8, 0.10, 0.68, capCol);

  drawCube(I, -15.5, 0.48, -0.7, 0.55, 0.96, 25.4, wallCol);
  drawCube(I, -15.5, 1.00, -0.7, 0.68, 0.10, 25.6, capCol);

  drawCube(I, 15.5, 0.48, -0.7, 0.55, 0.96, 25.4, wallCol);
  drawCube(I, 15.5, 1.00, -0.7, 0.68, 0.10, 25.6, capCol);

  // السور الجنوبي (جزآن حول فتحة البوابة)
  drawCube(I, -9.55, 0.48, LOT.gateZ, 12.1, 0.96, 0.55, wallCol);
  drawCube(I, -9.55, 1.00, LOT.gateZ, 12.3, 0.10, 0.68, capCol);

  drawCube(I, 9.55, 0.48, LOT.gateZ, 12.1, 0.96, 0.55, wallCol);
  drawCube(I, 9.55, 1.00, LOT.gateZ, 12.3, 0.10, 0.68, capCol);

  // مكتب "Stop Shop" الأحمر بجانب البوابة (مستوحى من صورة المرجع)
  const bx = -5.6, bz = 12.6;
  drawCube(I, bx, 0.10, bz, 3.0, 0.20, 2.5, capCol);
  drawCube(I, bx, 1.32, bz, 2.6, 2.24, 2.2, [0.88, 0.89, 0.92]);
  // واجهة زجاجية مضيئة ليلًا
  const winEm = state.nightFactor > 0.2 ? [0.42 * state.nightFactor, 0.36 * state.nightFactor, 0.20 * state.nightFactor] : BLACK;
  drawCube(I, bx + 1.31, 1.25, bz, 0.05, 1.35, 1.65, [0.20, 0.34, 0.50], winEm);
  drawCube(I, bx, 1.25, bz + 1.11, 1.95, 1.35, 0.05, [0.20, 0.34, 0.50], winEm);
  // لافتة "Stop Shop" الحمراء البارزة أعلى المكتب
  let signM = mat4Translate(I, bx, 2.75, bz);
  signM = mat4Scale(signM, 3.25, 0.65, 2.75);
  drawMesh(cubeGeo, signM, WHITE, state.nightFactor > 0.2 ? [0.18, 0.04, 0.04] : BLACK, 1.0, { tex: procTex.shopSignTex, gloss: 0.2 });

  // لافتة (P) الزرقاء المرتفعة بجانب المدخل
  drawCube(I, 4.3, 1.85, 12.1, 0.12, 3.7, 0.12, [0.72, 0.76, 0.82]);
  let pSignM = mat4Translate(I, 4.3, 3.85, 12.1);
  pSignM = mat4Scale(pSignM, 1.25, 1.25, 0.16);
  drawMesh(cubeGeo, pSignM, WHITE, state.nightFactor > 0.2 ? [0.05, 0.14, 0.32] : BLACK, 1.0, { tex: procTex.parkingPTex, gloss: 0.35 });

  // قاعدة البوابة المتحركة (Pedestal) ومصباح الحالة
  drawCube(I, -3.2, 0.58, LOT.gateZ, 0.56, 1.16, 0.56, [0.94, 0.72, 0.16]);
  drawCube(I, -3.2, 1.22, LOT.gateZ, 0.62, 0.14, 0.62, [0.18, 0.20, 0.24]);
  const gLedCol = state.gateOpen ? [0.15, 0.90, 0.38] : [0.95, 0.20, 0.20];
  const gLedEm  = state.gateOpen ? [0.10, 0.70, 0.28] : [0.75, 0.10, 0.10];
  drawCube(I, -3.2, 1.38, LOT.gateZ, 0.24, 0.18, 0.24, gLedCol, gLedEm);

  // عمود التوقّف المقابل على اليمين
  drawCube(I, 3.2, 0.52, LOT.gateZ, 0.42, 1.04, 0.42, [0.94, 0.72, 0.16]);
  drawCube(I, 3.2, 1.08, LOT.gateZ, 0.46, 0.12, 0.46, [0.18, 0.20, 0.24]);

  // ذراع البوابة المتحركة (يدور حول نقطة المفصل -3.0, 0.95, 11.5 بزاوية gateAngle)
  let gateMat = mat4Translate(I, -3.0, 0.95, LOT.gateZ);
  gateMat = mat4RotateZ(gateMat, state.gateAngle);

  const segCount = 6;
  const armLen = 6.0;
  const segLen = armLen / segCount;
  for (let i = 0; i < segCount; i++) {
    const col = i % 2 === 0 ? [0.88, 0.16, 0.18] : [0.96, 0.97, 0.99];
    drawCube(gateMat, segLen * (i + 0.5), 0, 0, segLen - 0.01, 0.15, 0.11, col);
  }
}

/** ترسم أعمدة الإنارة الأسطوانية الحديثة، الأشجار الطبيعية، الأقماع المرورية المدوّرة، والأبراج. */
function drawEnvironmentProps() {
  const I = mat4Identity();

  // 1) أعمدة الإنارة الواقعية (قاعدة أسطوانية + عمود معدني مستدق + ذراع مائل + كشاف LED)
  const bulbEm = state.nightFactor > 0.15
    ? [1.0 * state.nightFactor, 0.92 * state.nightFactor, 0.64 * state.nightFactor]
    : BLACK;
  const bulbCol = state.nightFactor > 0.15 ? [1.0, 0.97, 0.84] : [0.90, 0.93, 0.97];

  const drawLampPost = (lx, lz, dirX, dirZ) => {
    const yaw = Math.atan2(dirX, dirZ);
    let pm = mat4Translate(I, lx, 0, lz);
    pm = mat4RotateY(pm, yaw);

    // قاعدة خرسانية + قاعدة معدنية مستدقة
    let baseM = mat4Scale(pm, 0.44, 0.36, 0.44);
    drawMesh(taperPoleGeo, baseM, [0.42, 0.45, 0.50], BLACK, 1.0, { gloss: 0.18 });
    // عمود معدني أسطواني مستدق بطول 5.6م
    let mastM = mat4Translate(pm, 0, 0.32, 0);
    mastM = mat4Scale(mastM, 0.18, 5.4, 0.18);
    drawMesh(taperPoleGeo, mastM, [0.28, 0.32, 0.38], BLACK, 1.0, { gloss: 0.58 });
    // ذراع معدني مائل للخارج
    let armM = mat4Translate(pm, 0, 5.62, 0.62);
    armM = mat4RotateX(armM, -0.18);
    armM = mat4Scale(armM, 0.08, 0.08, 1.40);
    drawMesh(cubeGeo, armM, [0.30, 0.34, 0.40], BLACK, 1.0, { gloss: 0.55 });
    // رأس الكشاف الحديث (Cobra-head LED)
    drawCube(pm, 0, 5.72, 1.32, 0.34, 0.12, 0.64, [0.20, 0.24, 0.30]);
    drawCube(pm, 0, 5.64, 1.34, 0.26, 0.05, 0.50, bulbCol, bulbEm);

    // هالة ضوء دائرية ناعمة على الأرض ليلًا
    if (state.nightFactor > 0.2) {
      let poolM = mat4Translate(pm, 0, 0.015, 1.35);
      poolM = mat4Scale(poolM, 6.4, 0.004, 6.4);
      gl.depthMask(false);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      drawMesh(cubeGeo, poolM, [1.0, 0.90, 0.62], [0.45 * state.nightFactor, 0.38 * state.nightFactor, 0.18 * state.nightFactor], 0.22 * state.nightFactor, { tex: procTex.carShadowTex, gloss: 0.0 });
      gl.disable(gl.CULL_FACE);
      gl.depthMask(true);
    }
  };

  // أعمدة أركان الجراج
  drawLampPost(-14.6, -12.0,  1, 0);
  drawLampPost( 14.6, -12.0, -1, 0);
  drawLampPost(-14.6,  10.4,  1, 0);
  drawLampPost( 14.6,  10.4, -1, 0);
  // أعمدة إنارة على جانبي الشارع الرئيسي الممتد (مع إخفاء الأعمدة البعيدة أو خلف الكاميرا)
  const lampMaxDist = isTouchDevice ? 70 : 110;
  for (let lx = -186; lx <= 186; lx += 22) {
    if (Math.abs(lx) < 8) continue;
    if (isPointVisible(lx, 21.3, 6, lampMaxDist)) drawLampPost(lx, 21.3, 0,  1);
    if (isPointVisible(lx, 44.8, 6, lampMaxDist)) drawLampPost(lx, 44.8, 0, -1);
  }

  // 2) الأشجار الواقعية (مجسم GLB بخامة لحاء وأوراق حقيقية مقصوصة بالـ Alpha Cutout + احتياطي سلس أثناء التحميل)
  const treeModel = loadedCarModels.realisticTree;
  const drawTreeNode = (nodeIdx, parentMat) => {
    const node = treeModel.nodes[nodeIdx];
    if (!node) return;
    let m = parentMat;
    if (node.matrix) {
      m = mat4Multiply(m, node.matrix);
    } else {
      if (node.translation) m = mat4Translate(m, node.translation[0], node.translation[1], node.translation[2]);
      if (node.rotation) m = mat4Multiply(m, mat4FromQuat(node.rotation));
      if (node.scale) m = mat4Scale(m, node.scale[0], node.scale[1], node.scale[2]);
    }
    if (typeof node.mesh === "number") {
      for (const prim of treeModel.meshes[node.mesh]) {
        const mat = prim.matIdx >= 0 ? treeModel.materials[prim.matIdx] : null;
        if (mat && mat.isFoliage) {
          // أوراق شجر حقيقية بتقنية Alpha Cutout لعزل الخلفية بدقة وحل مشاكل ترتيب العمق
          drawMesh(prim, m, WHITE, BLACK, 1.0, { tex: mat.tex, gloss: 0.08, alphaCutoff: 0.42 });
        } else {
          // جذع وفروع الشجرة بخامة لحاء الخشب الطبيعية
          drawMesh(prim, m, mat && mat.tex ? WHITE : [0.40, 0.27, 0.17], BLACK, 1.0, { tex: mat ? mat.tex : null, gloss: 0.05 });
        }
      }
    }
    if (node.children) {
      for (const childIdx of node.children) drawTreeNode(childIdx, m);
    }
  };

  const drawTree = (tx, tz, sc, dist) => {
    // ظل أرضي دائري ناعم تحت الشجرة
    let shM = mat4Translate(I, tx - 0.35 * sc, 0.012, tz - 0.28 * sc);
    shM = mat4Scale(shM, (treeModel ? 3.8 : 2.8) * sc, 0.004, (treeModel ? 3.8 : 2.8) * sc);
    gl.depthMask(false);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    drawMesh(cubeGeo, shM, [0.02, 0.04, 0.02], BLACK, lerp(0.36, 0.15, state.nightFactor), { tex: procTex.carShadowTex, gloss: 0.0 });
    gl.disable(gl.CULL_FACE);
    gl.depthMask(true);

    // نظام LOD: الأشجار القريبة بالمجسم الواقعي الكامل (مُسطَّح مرة واحدة لسرعة فائقة)، والبعيدة بالشكل السلس الخفيف
    const highDetailDist = isTouchDevice ? 36 : 80;
    if (treeModel && treeModel.bounds && dist < highDetailDist) {
      if (!treeModel._flatPrims) {
        const flat = [];
        const walkFlat = (nodeIdx, pm) => {
          const node = treeModel.nodes[nodeIdx];
          if (!node) return;
          let m = pm;
          if (node.matrix) {
            m = mat4Multiply(m, node.matrix);
          } else {
            if (node.translation) m = mat4Translate(m, node.translation[0], node.translation[1], node.translation[2]);
            if (node.rotation) m = mat4Multiply(m, mat4FromQuat(node.rotation));
            if (node.scale) m = mat4Scale(m, node.scale[0], node.scale[1], node.scale[2]);
          }
          if (typeof node.mesh === "number") {
            for (const prim of treeModel.meshes[node.mesh]) {
              const mat = prim.matIdx >= 0 ? treeModel.materials[prim.matIdx] : null;
              flat.push({ prim, localMat: m, mat });
            }
          }
          if (node.children) {
            for (const c of node.children) walkFlat(c, m);
          }
        };
        for (const rootIdx of treeModel.sceneRoots) walkFlat(rootIdx, I);
        treeModel._flatPrims = flat;
      }
      const b = treeModel.bounds;
      const s = (5.8 * sc) / Math.max(b.size[1], 0.01);
      const yawVar = ((tx * 1.7 + tz * 2.3) % (Math.PI * 2));
      let tm = mat4Translate(I, tx, 0, tz);
      tm = mat4RotateY(tm, yawVar);
      tm = mat4Scale(tm, s, s, s);
      tm = mat4Translate(tm, -b.center[0], -b.min[1], -b.center[2]);
      for (const fp of treeModel._flatPrims) {
        const wm = mat4Multiply(tm, fp.localMat);
        if (fp.mat && fp.mat.isFoliage) {
          drawMesh(fp.prim, wm, WHITE, BLACK, 1.0, { tex: fp.mat.tex, gloss: 0.08, alphaCutoff: 0.42 });
        } else {
          drawMesh(fp.prim, wm, fp.mat && fp.mat.tex ? WHITE : [0.40, 0.27, 0.17], BLACK, 1.0, { tex: fp.mat ? fp.mat.tex : null, gloss: 0.05 });
        }
      }
      return;
    }

    // شكل احتياطي سلس يظهر فورًا لحين اكتمال تحميل مجسم الشجرة الواقعي
    let trM = mat4Translate(I, tx, 0, tz);
    trM = mat4Scale(trM, 0.44 * sc, 2.1 * sc, 0.44 * sc);
    drawMesh(taperPoleGeo, trM, [0.40, 0.27, 0.17], BLACK, 1.0, { gloss: 0.06 });

    // تاج أوراق الشجرة المكوّن من 5 كرات ناعمة بدرجات خضراء متناسقة
    const puffs = [
      [ 0.00, 2.65,  0.00, 1.75, 1.55, 1.75, [0.18, 0.46, 0.21]],
      [-0.62, 2.35,  0.38, 1.22, 1.12, 1.22, [0.22, 0.52, 0.24]],
      [ 0.64, 2.42, -0.32, 1.26, 1.14, 1.26, [0.20, 0.49, 0.22]],
      [ 0.18, 2.38,  0.66, 1.15, 1.08, 1.15, [0.26, 0.58, 0.28]],
      [-0.12, 3.25, -0.08, 1.22, 1.10, 1.22, [0.28, 0.62, 0.29]],
    ];
    for (const [ox, oy, oz, sx, sy, sz, col] of puffs) {
      let fm = mat4Translate(I, tx + ox * sc, oy * sc, tz + oz * sc);
      fm = mat4Scale(fm, sx * sc, sy * sc, sz * sc);
      drawMesh(sphereGeo, fm, col, BLACK, 1.0, { gloss: 0.08 });
    }
  };
  const treeMaxDist = isTouchDevice ? 65 : 105;
  for (const [tx, tz, sc] of TREES) {
    // استبعاد الأشجار خلف الكاميرا أو خارج مدى ضباب الأفق للحفاظ على سلاسة الإطارات (FPS)
    if (!isPointVisible(tx, tz, 8, treeMaxDist)) continue;
    const dist = Math.hypot(tx - state.cam.eye[0], tz - state.cam.eye[2]);
    drawTree(tx, tz, sc, dist);
  }

  // 3) الأقماع المرورية الواقعية (مخروط دائري أملس بخامة شرائط عاكسة حمراء وبيضاء)
  const drawTrafficCone = (cx, cz) => {
    // قاعدة مطاطية عريضة
    drawCube(I, cx, 0.025, cz, 0.46, 0.05, 0.46, [0.88, 0.16, 0.06]);
    // الجسم المخروطي الدائري الأملس مع الشريطان العاكسان
    let cm = mat4Translate(I, cx, 0.045, cz);
    drawMesh(coneGeo, cm, WHITE, BLACK, 1.0, { tex: procTex.coneTex, gloss: 0.28 });
  };
  const cones = [
    [-4.75, 14.2], [-4.75, 16.4], [-4.75, 18.6],
    [ 4.75, 14.2], [ 4.75, 16.4], [ 4.75, 18.6],
    [-8.3, -6.2], [-8.3, -8.8], [ 8.3, -6.2], [ 8.3, -8.8],
    [-14.2, -5.8], [14.2, -5.8], [-14.2, 6.2], [14.2, 6.2],
  ];
  for (const [cx, cz] of cones) drawTrafficCone(cx, cz);

  // الأبراج وناطحات السحاب بواجهة زجاجية واقعية في الخلفية
  const bldgMaxDist = isTouchDevice ? 95 : 130;
  for (const b of BUILDINGS) {
    if (!isPointVisible(b.x, b.z, 14, bldgMaxDist)) continue;
    let bm = mat4Translate(I, b.x, b.h * 0.5 - 0.1, b.z);
    bm = mat4Scale(bm, b.w, b.h, b.d);
    const bEm = state.nightFactor > 0.25 ? [0.06 * state.nightFactor, 0.06 * state.nightFactor, 0.04 * state.nightFactor] : BLACK;
    drawMesh(cubeGeo, bm, b.col, bEm, 1.0, { tex: procTex.buildingTex, gloss: 0.35 });
    drawCube(I, b.x, b.h - 0.02, b.z, b.w + 0.35, 0.28, b.d + 0.35, [0.58, 0.64, 0.72]);
  }
}

// اتجاه الشمس الثابت (يُستخدم لكلٍ من الإضاءة وإسقاط الظل المسطح 3D!)
const SUN_DIR = [0.55, 0.85, 0.42];

// ضبط أبعاد الـ Canvas فقط عند تحميل الصفحة أو تغيير حجم الشاشة (لتفادي Layout Reflow كل إطار!)
function resizeCanvas() {
  const dpr = isTouchDevice
    ? Math.min(window.devicePixelRatio || 1, 1.35)
    : Math.min(window.devicePixelRatio || 1, 1.75);
  const width = Math.max(1, Math.floor(canvas.clientWidth * dpr));
  const height = Math.max(1, Math.floor(canvas.clientHeight * dpr));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
}
resizeCanvas();
if (typeof window !== "undefined") {
  window.addEventListener("resize", resizeCanvas, { passive: true });
  window.addEventListener("orientationchange", resizeCanvas, { passive: true });
}

/** ترسم الإطار الكامل: السماء أولًا، ثم جميع مجسمات الموقف والسيارات والظلال المسقطة. */
function renderScene() {
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearStencil(0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);

  // 1) رسم السماء كخلفية كاملة مع تعطيل اختبار العمق مؤقتًا
  gl.disable(gl.DEPTH_TEST);
  gl.useProgram(skyProgram);
  gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
  gl.vertexAttribPointer(skyLocs.aPos, 2, gl.FLOAT, false, 0, 0);
  gl.enableVertexAttribArray(skyLocs.aPos);
  gl.uniform1f(skyLocs.uSunOffset, Math.sin(state.cam.yaw * 0.5));
  gl.uniform1f(skyLocs.uNightFactor, state.nightFactor);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  // 2) تفعيل اختبار العمق (الشفافية تُفعَّل تلقائيًا داخل drawMesh للأجسام الشفافة فقط لتسريع الرسم)
  gl.enable(gl.DEPTH_TEST);
  gl.disable(gl.BLEND);
  blendEnabled = false;
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

  const fdx = state.cam.target[0] - state.cam.eye[0];
  const fdz = state.cam.target[2] - state.cam.eye[2];
  const fLen = Math.hypot(fdx, fdz) || 1;
  camFwdX = fdx / fLen;
  camFwdZ = fdz / fLen;

  const aspect = canvas.width / Math.max(1, canvas.height);
  const proj = mat4Perspective((48 * Math.PI) / 180, aspect, 0.5, 160);
  const view = mat4LookAt(state.cam.eye, state.cam.target, [0, 1, 0]);
  const viewProj = mat4Multiply(proj, view);

  const fogCol = [
    lerp(0.86, 0.08, state.nightFactor),
    lerp(0.92, 0.12, state.nightFactor),
    lerp(0.98, 0.22, state.nightFactor),
  ];

  gl.useProgram(meshProgram);
  activeGeo = null;
  activeTex = null;
  lastUseTex = -1;
  lastGloss = -1;
  lastAlpha = -1;
  lastAlphaCutoff = -1;
  gl.uniform1i(meshLocs.uTex, 0);
  gl.uniformMatrix4fv(meshLocs.uViewProj, false, viewProj);
  gl.uniform3fv(meshLocs.uLightDir, SUN_DIR);
  gl.uniform1f(meshLocs.uNightFactor, state.nightFactor);
  gl.uniform3fv(meshLocs.uCamPos, state.cam.eye);
  gl.uniform3fv(meshLocs.uFogColor, fogCol);

  // رسم البيئة الثابتة والمواقف
  drawGroundAndRoads();
  drawParkingBays();
  drawWallsBoothAndGate();
  drawEnvironmentProps();

  // رسم السيارات الـ 4 المركونة مسبقًا (مع استبعاد ما هو خلف الكاميرا أو بعيد جدًا)
  const carMaxDist = isTouchDevice ? 65 : 95;
  for (const bay of PARKING_BAYS) {
    if (!bay.occupied) continue;
    if (!isPointVisible(bay.x, bay.z, 5, carMaxDist)) continue;
    drawCar({
      x: bay.x,
      z: bay.z,
      yaw: bay.heading,
      color: bay.carColor,
      style: bay.style,
      lightsOn: false,
      braking: false,
      reversing: false,
      isPlayer: false,
      plateId: bay.id,
    });
  }

  // رسم سيارة اللاعب في الأعلى مع تفعيل الشفافية لأشعة المصابيح الأمامية
  drawCar({
    x: state.car.x,
    z: state.car.z,
    yaw: state.car.yaw,
    color: [0.14, 0.39, 0.92],
    style: "sedan",
    steerAngle: state.car.steerAngle,
    wheelSpin: state.car.wheelSpin,
    wholeScale: state.scale.whole,
    bodyScale: state.scale.body,
    wheelsScale: state.scale.wheels,
    lightsOn: state.lightsOn,
    braking: state.car.braking,
    reversing: state.car.reversing,
    pitch: state.car.pitch,
    roll: state.car.roll,
    isPlayer: true,
    plateId: "player",
  });
}
