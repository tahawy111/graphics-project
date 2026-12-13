// دالة فورية (IIFE) لعزل جميع متغيرات ودوال WebGL وحالة المحاكاة عن النطاق العام (Global Scope).
(() => {
  "use strict";

  // =========================================================================
  // 1. تهيئة سياق الرسم WebGL
  // =========================================================================
  const canvas = document.getElementById("gl-canvas");
  // طلب سياق WebGL مع تفعيل تنعيم الحواف (antialias)، وخلفية غير شفافة لأن السماء تملأ الشاشة،
  // وتفضيل معالج الرسوميات عالي الأداء.
  const gl = canvas.getContext("webgl", {
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
  });

  if (!gl) {
    alert("WebGL is not supported in this browser.");
    return;
  }

  // =========================================================================
  // 2. مكتبة رياضيات المصفوفات 4×4 والمتجهات (Column-Major لـ WebGL)
  // =========================================================================
  // يعني إيه "مصفوفة" (Matrix) أصلًا؟
  // - ببساطة، المصفوفة هي "جدول أرقام" مرتب في صفوف وأعمدة (زي جدول Excel صغير).
  // - في الجرافيكس 3D، أي نقطة في الفضاء ليها 3 إحداثيات: (x يمين/يسار، y فوق/تحت، z قدام/ورا).
  // - بنستخدم مصفوفة 4×4 (4 صفوف × 4 أعمدة = 16 رقم) كـ "آلة تحويل" أو "وصفة" بتقول لكرت الشاشة:
  //   1) حرّك الجسم فين؟ (Translation)
  //   2) لفّه بزاوية كام؟ (Rotation)
  //   3) كبّره أو صغّره قد إيه؟ (Scale)
  // - ليه 4×4 مش 3×3؟ لأن الخانة الرابعة (اسمها W) بتسمح لنا ندمج "التحريك" مع "الدوران والتكبير"
  //   في عملية ضرب واحدة، وكمان بتسمح للكاميرا تحسب المنظور (القريب كبير والبعيد صغير).
  // - الميزة السحرية: لو عايز تحرك جسم ثم تلفه ثم تصغره، مش لازم تحسب كل نقطة 3 مرات؛
  //   بتضرب الـ 3 مصفوفات في بعض فتطلعلك مصفوفة واحدة فيها كل الحركات دي مع بعض!
  //
  // شكل المصفوفة في الذاكرة (16 خانة من index 0 لـ 15) بترتيب الأعمدة (Column-Major) اللي WebGL بيفهمه:
  // العمود 0: [0, 1, 2, 3]  | العمود 1: [4, 5, 6, 7]
  // العمود 2: [8, 9, 10, 11] | العمود 3 (الإزاحة X,Y,Z): [12, 13, 14, 15]

  /** تنشئ مصفوفة الوحدة (Identity Matrix): القطر الرئيسي = 1 والباقي = 0 (معناها "بدون أي تغيير"). */
  function mat4Identity(out = new Float32Array(16)) {
    out.fill(0); // تصفير الـ 16 خانة
    out[0] = 1;  // مقياس X = 1
    out[5] = 1;  // مقياس Y = 1
    out[10] = 1; // مقياس Z = 1
    out[15] = 1; // معامل التجانس W = 1 (ضروري لحسابات الإسقاط 3D)
    return out;
  }

  /** تُرجع نسخة مستقلة (Float32Array) من مصفوفة 4×4. */
  function mat4Clone(m) {
    return new Float32Array(m);
  }

  /** تضرب مصفوفتين 4×4 (a × b) لدمج تحويلين معًا (مثلاً: تحريك ثم تدوير). */
  function mat4Multiply(a, b, out = new Float32Array(16)) {
    // قراءة صفوف المصفوفة الأولى a
    const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
    const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
    const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
    const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

    // ضرب كل عمود من b في صفوف a لتكوين الناتج في out
    for (let i = 0; i < 4; i++) {
      const b0 = b[i * 4];
      const b1 = b[i * 4 + 1];
      const b2 = b[i * 4 + 2];
      const b3 = b[i * 4 + 3];
      out[i * 4]     = a00 * b0 + a10 * b1 + a20 * b2 + a30 * b3;
      out[i * 4 + 1] = a01 * b0 + a11 * b1 + a21 * b2 + a31 * b3;
      out[i * 4 + 2] = a02 * b0 + a12 * b1 + a22 * b2 + a32 * b3;
      out[i * 4 + 3] = a03 * b0 + a13 * b1 + a23 * b2 + a33 * b3;
    }
    return out;
  }

  /** تحرّك الجسم (Translation) بإزاحة (x يمين/يسار، y فوق/تحت، z قدام/ورا). */
  function mat4Translate(m, x, y, z) {
    const t = mat4Identity();
    t[12] = x; // الخانة 12 مسؤولة عن الإزاحة على محور X
    t[13] = y; // الخانة 13 مسؤولة عن الإزاحة على محور Y
    t[14] = z; // الخانة 14 مسؤولة عن الإزاحة على محور Z
    return mat4Multiply(m, t);
  }

  /** تغيّر حجم الجسم (Scale) بضرب أبعاده في (x للعرض، y للطول، z للعمق). */
  function mat4Scale(m, x, y, z) {
    const s = mat4Identity();
    s[0] = x;  // الخانة 0: معامل التكبير في اتجاه X
    s[5] = y;  // الخانة 5: معامل التكبير في اتجاه Y
    s[10] = z; // الخانة 10: معامل التكبير في اتجاه Z
    return mat4Multiply(m, s);
  }

  /** تدوّر الجسم حول محور X (يميل للأمام/الخلف مثل حركة الذراع والساق) بزاوية rad بالراديان. */
  function mat4RotateX(m, rad) {
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const r = mat4Identity();
    r[5] = c;   r[9] = -s; // تدوير إحداثيات Y و Z
    r[6] = s;   r[10] = c;
    return mat4Multiply(m, r);
  }

  /** تدوّر الجسم حول محور Y (يلف يمين/يسار مثل التفات الرأس أو اتجاه الروبوت) بزاوية rad. */
  function mat4RotateY(m, rad) {
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const r = mat4Identity();
    r[0] = c;   r[8] = s;  // تدوير إحداثيات X و Z
    r[2] = -s;  r[10] = c;
    return mat4Multiply(m, r);
  }

  /** تدوّر الجسم حول محور Z (يميل جانبيًا مثل البندول) بزاوية rad. */
  function mat4RotateZ(m, rad) {
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const r = mat4Identity();
    r[0] = c;   r[4] = -s; // تدوير إحداثيات X و Y
    r[1] = s;   r[5] = c;
    return mat4Multiply(m, r);
  }

  /**
   * مصفوفة الإسقاط المنظوري (Perspective): تحوّل العالم 3D إلى شاشة 2D بحيث الأجسام البعيدة تبدو أصغر.
   * - fovRad: زاوية فتحة الكاميرا الرأسية بالراديان (كلما زادت اتسعت الرؤية).
   * - aspect: نسبة عرض الشاشة إلى ارتفاعها (Width / Height) لمنع مطّ الصورة.
   * - near: أقرب مسافة تراها الكاميرا (0.1 متر).
   * - far: أبعد مسافة تراها الكاميرا (160 متر).
   */
  function mat4Perspective(fovRad, aspect, near, far) {
    const f = 1.0 / Math.tan(fovRad / 2); // البعد البؤري للكاميرا
    const nf = 1 / (near - far);
    const out = new Float32Array(16);
    out[0] = f / aspect;                  // تحجيم أفقي حسب نسبة الشاشة
    out[5] = f;                           // تحجيم رأسي حسب زاوية الرؤية
    out[10] = (far + near) * nf;          // تحويل عمق Z لنطاق WebGL [-1, 1]
    out[11] = -1;                         // ينسخ -Z إلى W للقسمة المنظورية (كلما زاد البعد صغر الحجم)
    out[14] = 2 * far * near * nf;        // إزاحة العمق بين near و far
    return out;
  }

  /**
   * مصفوفة الكاميرا (View Matrix): تحرك العالم كله عكس مكان الكاميرا كأن الكاميرا هي مركز الكون.
   * - eye: مكان الكاميرا [x, y, z].
   * - target: النقطة التي تنظر إليها الكاميرا [x, y, z].
   * - up: اتجاه "الأعلى" للكاميرا، عادةً [0, 1, 0] (محور Y).
   */
  function mat4LookAt(eye, target, up) {
    // 1) حساب متجه Z (المحور الخلفي للكاميرا = من الهدف إلى الكاميرا) ثم توحيده (طوله = 1)
    let zx = eye[0] - target[0];
    let zy = eye[1] - target[1];
    let zz = eye[2] - target[2];
    let len = Math.hypot(zx, zy, zz) || 1;
    zx /= len;
    zy /= len;
    zz /= len;

    // 2) حساب متجه X (يمين الكاميرا) بالضرب الاتجاهي (Cross Product) بين up و Z
    let xx = up[1] * zz - up[2] * zy;
    let xy = up[2] * zx - up[0] * zz;
    let xz = up[0] * zy - up[1] * zx;
    len = Math.hypot(xx, xy, xz) || 1;
    xx /= len;
    xy /= len;
    xz /= len;

    // 3) حساب متجه Y (أعلى الكاميرا الحقيقي) بالضرب الاتجاهي بين Z و X
    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;

    // 4) تجميع محاور الدوران + إزاحة الكاميرا السالبة في المصفوفة
    const out = new Float32Array(16);
    out[0] = xx; out[4] = xy; out[8]  = xz; out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
    out[1] = yx; out[5] = yy; out[9]  = yz; out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
    out[2] = zx; out[6] = zy; out[10] = zz; out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
    out[3] = 0;  out[7] = 0;  out[11] = 0;  out[15] = 1;
    return out;
  }

  /** تحسب معكوس مصفوفة 4×4 (تُستخدم في الـ Raycasting لاختيار أجزاء الروبوت) أو تُرجع null إذا كان المحدد صفرًا. */
  function mat4Invert(m) {
    const inv = new Float32Array(16);
    const a00 = m[0],  a01 = m[1],  a02 = m[2],  a03 = m[3];
    const a10 = m[4],  a11 = m[5],  a12 = m[6],  a13 = m[7];
    const a20 = m[8],  a21 = m[9],  a22 = m[10], a23 = m[11];
    const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];

    const b00 = a00 * a11 - a01 * a10;
    const b01 = a00 * a12 - a02 * a10;
    const b02 = a00 * a13 - a03 * a10;
    const b03 = a01 * a12 - a02 * a11;
    const b04 = a01 * a13 - a03 * a11;
    const b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30;
    const b07 = a20 * a32 - a22 * a30;
    const b08 = a20 * a33 - a23 * a30;
    const b09 = a21 * a32 - a22 * a31;
    const b10 = a21 * a33 - a23 * a31;
    const b11 = a22 * a33 - a23 * a32;

    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (Math.abs(det) < 1e-8) return null;
    det = 1.0 / det;

    inv[0]  = (a11 * b11 - a12 * b10 + a13 * b09) * det;
    inv[1]  = (a02 * b10 - a01 * b11 - a03 * b09) * det;
    inv[2]  = (a31 * b05 - a32 * b04 + a33 * b03) * det;
    inv[3]  = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    inv[4]  = (a12 * b08 - a10 * b11 - a13 * b07) * det;
    inv[5]  = (a00 * b11 - a02 * b08 + a03 * b07) * det;
    inv[6]  = (a32 * b02 - a30 * b05 - a33 * b01) * det;
    inv[7]  = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    inv[8]  = (a10 * b10 - a11 * b08 + a13 * b06) * det;
    inv[9]  = (a01 * b08 - a00 * b10 - a03 * b06) * det;
    inv[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
    inv[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    inv[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
    inv[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
    inv[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
    inv[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return inv;
  }

  /** تضرب مصفوفة 4×4 في متجه رباعي `v` = [x, y, z, w]. */
  function transformVec4(m, v) {
    return [
      m[0] * v[0] + m[4] * v[1] + m[8]  * v[2] + m[12] * v[3],
      m[1] * v[0] + m[5] * v[1] + m[9]  * v[2] + m[13] * v[3],
      m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14] * v[3],
      m[3] * v[0] + m[7] * v[1] + m[11] * v[2] + m[15] * v[3],
    ];
  }

  // =========================================================================
  // 3. تجميع وبناء برامج الـ Shaders في WebGL
  // =========================================================================

  /** تترجم كود Vertex أو Fragment Shader من لغة GLSL. */
  function createShader(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error("Shader compile error:", gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  /** تربط Vertex Shader مع Fragment Shader لتكوين برنامج WebGL متكامل. */
  function createProgram(vsSource, fsSource) {
    const vs = createShader(gl.VERTEX_SHADER, vsSource);
    const fs = createShader(gl.FRAGMENT_SHADER, fsSource);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error("Program link error:", gl.getProgramInfoLog(prog));
      return null;
    }
    return prog;
  }

  // برنامج رسم السماء: يرسم مربعًا يملأ الشاشة عند عمق 0.999 بتدرج لوني عمودي للسماء مع وهج شمس خفيف.
  // ملاحظة للمبتدئين: الـ Vertex Shader يحدد مكان النقاط على الشاشة، والـ Fragment Shader يحدد لون كل بكسل.
  const skyProgram = createProgram(
    `
    attribute vec2 aPos; // إحداثيات الزاوية على الشاشة من -1 إلى +1
    varying vec2 vUv;    // إحداثيات من 0 إلى 1 تُمرّر للـ Fragment Shader
    void main() {
      vUv = aPos * 0.5 + 0.5;          // تحويل النطاق [-1, 1] إلى [0, 1]
      gl_Position = vec4(aPos, 0.999, 1.0); // عمق 0.999 يجعل السماء في أقصى الخلفية
    }
    `,
    `
    precision mediump float;
    varying vec2 vUv;
    uniform float uSunOffset; // إزاحة أفقية للشمس حسب دوران الكاميرا
    void main() {
      float h = clamp(vUv.y, 0.0, 1.0); // الارتفاع الرأسي من 0 (أسفل) إلى 1 (أعلى)
      vec3 horizonCol = vec3(0.91, 0.96, 1.00); // لون الأفق (أبيض مزرق فاتح جدًا)
      vec3 midSkyCol  = vec3(0.73, 0.88, 0.99); // لون منتصف السماء (سماوي ناعم)
      vec3 zenithCol  = vec3(0.49, 0.77, 0.98); // لون قمة السماء (أزرق سماوي أغمق)

      // مزج تدريجي ناعم بين الألوان الثلاثة حسب الارتفاع h
      vec3 col = mix(horizonCol, midSkyCol, smoothstep(0.0, 0.45, h));
      col = mix(col, zenithCol, smoothstep(0.35, 1.0, h));

      // رسم قرص وهج الشمس عند (0.72، 0.78) مع مطّ بسيط (1.4) ليعادل نسبة الشاشة
      vec2 sunPos = vec2(0.72 + uSunOffset * 0.12, 0.78);
      float sunDist = length((vUv - sunPos) * vec2(1.4, 1.0));
      col += vec3(1.0, 0.96, 0.85) * exp(-sunDist * 4.5) * 0.25; // توهج أسي ناعم بقوة 25%

      gl_FragColor = vec4(col, 1.0); // اللون النهائي للبكسل (شفافية 1.0 = معتم تمامًا)
    }
    `
  );

  // برنامج الشبكة الأرضية اللانهائية: يرسم مستوى أفقيًا يتحرك مع الكاميرا بخطوط فرعية (1م) ورئيسية (4م) تتلاشى مع الضباب.
  const gridProgram = createProgram(
    `
    attribute vec3 aPos;
    uniform mat4 uViewProj;  // مصفوفة الكاميرا × الإسقاط لتحويل العالم إلى شاشة
    uniform vec2 uGridOrigin; // مركز الشبكة المثبت بمضاعفات 4م حول الكاميرا لتبدو لا نهائية
    varying vec3 vWorldPos;
    void main() {
      vec3 worldPos = vec3(aPos.x + uGridOrigin.x, aPos.y, aPos.z + uGridOrigin.y);
      vWorldPos = worldPos;
      gl_Position = uViewProj * vec4(worldPos, 1.0);
    }
    `,
    `
    precision mediump float;
    varying vec3 vWorldPos;
    uniform vec3 uCamPos;   // موضع الكاميرا لحساب المسافة والضباب
    uniform vec3 uFogColor; // لون الضباب البعيد

    void main() {
      float dist = length(vWorldPos.xz - uCamPos.xz); // المسافة الأفقية عن الكاميرا

      // عرض تنعيم الخطوط يزيد مع المسافة (0.02 + 0.0032 * dist) لمنع تكسّر الخطوط البعيدة
      float aaWidth = 0.02 + dist * 0.0032;

      // خطوط فرعية كل 1 متر (fract تأخذ الجزء العشري لتكرار الشبكة)
      vec2 minorCoord = abs(fract(vWorldPos.xz - 0.5) - 0.5);
      float minorLine = 1.0 - smoothstep(0.0, aaWidth, min(minorCoord.x, minorCoord.y));

      // خطوط رئيسية كل 4 أمتار (0.25 = 1/4)
      vec2 majorCoord = abs(fract(vWorldPos.xz * 0.25 - 0.5) - 0.5) * 4.0;
      float majorLine = 1.0 - smoothstep(0.0, aaWidth * 1.4, min(majorCoord.x, majorCoord.y));

      vec3 baseGround = vec3(0.920, 0.948, 0.975); // لون أرضية الشبكة الفاتح
      vec3 minorCol   = vec3(0.750, 0.825, 0.915); // لون الخطوط الفرعية (1م)
      vec3 majorCol   = vec3(0.560, 0.680, 0.840); // لون الخطوط الرئيسية (4م)

      vec3 col = mix(baseGround, minorCol, minorLine * 0.70); // دمج الخطوط الفرعية بنسبة 70%
      col = mix(col, majorCol, majorLine * 0.85);             // دمج الخطوط الرئيسية بنسبة 85%

      // ضباب يبدأ من مسافة 14 متر ويكتمل عند 72 متر لدمج الأرضية مع الأفق
      float fogFactor = smoothstep(14.0, 72.0, dist);
      col = mix(col, uFogColor, fogFactor);

      gl_FragColor = vec4(col, 1.0);
    }
    `
  );

  // البرنامج الرئيسي لرسم المجسمات: يرسم كل المكعبات (أجزاء الروبوت، المباني، العناصر، وظل الروبوت الناعم).
  const meshProgram = createProgram(
    `
    attribute vec3 aPos;    // موضع النقطة في المكعب القياسي [-0.5, 0.5]
    attribute vec3 aNormal; // الاتجاه العمودي للسطح لحساب الإضاءة
    uniform mat4 uModel;    // مصفوفة المجسم (مكانه وحجمه ودورانه في العالم)
    uniform mat4 uViewProj; // مصفوفة الكاميرا × الإسقاط
    varying vec3 vNormal;
    varying vec3 vWorldPos;
    varying vec3 vLocalPos;
    void main() {
      vec4 world = uModel * vec4(aPos, 1.0);
      vWorldPos = world.xyz;
      vLocalPos = aPos;
      vNormal = mat3(uModel) * aNormal; // تدوير المتجه العمودي مع دوران المجسم
      gl_Position = uViewProj * world;
    }
    `,
    `
    precision mediump float;
    varying vec3 vNormal;
    varying vec3 vWorldPos;
    varying vec3 vLocalPos;
    uniform vec3 uColor;      // اللون الأساسي للقطعة (RGB)
    uniform float uHighlight; // نسبة التمييز الأزرق عند تحديد الجزء أو الوقوف عليه بالماوس
    uniform float uEmissive;  // قوة التوهج الذاتي (مثل العيون المضيئة والمصابيح)
    uniform float uAlpha;     // الشفافية (1.0 = معتم، أقل من 1 = شفاف مثل الظل)
    uniform float uUnlit;     // 1.0 = وضع الظل الدائري بدون إضاءة، 0.0 = إضاءة كاملة
    uniform vec3 uCamPos;
    uniform vec3 uFogColor;

    void main() {
      // وضع خاص بدون إضاءة (Unlit) يُستخدم لرسم ظل دائري ناعم متلاشي تحت الروبوت
      if (uUnlit > 0.5) {
        float r = length(vLocalPos.xz * 2.0); // المسافة من المركز (0 بالمنتصف، 1 عند الحافة)
        float blur = exp(-r * r * 3.0) * smoothstep(1.0, 0.18, r); // تلاشي ناعم للظل نحو الحواف
        gl_FragColor = vec4(uColor, uAlpha * blur);
        return;
      }

      // نموذج الإضاءة: إضاءة محيطية نصف كروية + إضاءة منتشرة (Diffuse) + لمعة (Specular) + إضاءة حواف (Fresnel Rim)
      vec3 N = normalize(vNormal);                          // العمودي على السطح (طوله = 1)
      vec3 L = normalize(vec3(0.55, 0.95, 0.65));           // اتجاه ضوء الشمس (أعلى اليمين والأمام)
      vec3 V = normalize(uCamPos - vWorldPos);              // اتجاه النظر من السطح نحو الكاميرا
      vec3 H = normalize(L + V);                            // متجه منتصف المسافة لحساب اللمعة

      float hemi = N.y * 0.5 + 0.5;                         // 1 للأسطح المواجهة للسماء، 0 للأسطح المواجهة للأرض
      vec3 ambient = mix(vec3(0.52, 0.54, 0.58), vec3(0.66, 0.72, 0.79), hemi); // ظل بارد تحت وإضاءة أفتح فوق
      float diff = max(dot(N, L), 0.0) * 0.46;              // شدة الضوء المباشر (بحد أقصى 46%)
      float spec = pow(max(dot(N, H), 0.0), 32.0) * 0.07;   // لمعة سطحية مركزة (الأس 32 يحدد حدة اللمعة)
      float rim  = pow(1.0 - max(dot(N, V), 0.0), 3.0) * 0.08; // إضاءة خفيفة على الحواف الجانبية (8%)

      // جمع الإضاءة الأساسية + اللمعة الذهبية الخفيفة + إضاءة الحواف السماوية
      vec3 lit = uColor * (ambient + diff) + vec3(1.0, 0.98, 0.92) * spec + vec3(0.85, 0.93, 1.0) * rim;
      lit += uColor * uEmissive;                            // إضافة التوهج الذاتي للأجزاء المضيئة
      lit = mix(lit, vec3(0.32, 0.68, 1.0), uHighlight);    // مزج لون التحديد الأزرق إذا كان الجزء محددًا

      // ضباب المسافة يبدأ من 20م ويكتمل عند 82م
      float dist = length(vWorldPos - uCamPos);
      float fogFactor = smoothstep(20.0, 82.0, dist);
      vec3 finalCol = mix(lit, uFogColor, fogFactor);

      gl_FragColor = vec4(finalCol, uAlpha);
    }
    `
  );

  // =========================================================================
  // 4. مخازن الهندسة الثابتة (Buffers: السماء، الشبكة، المكعب القياسي)
  // =========================================================================
  // في WebGL، البيانات تُرفع مرة واحدة لذاكرة كرت الشاشة (GPU) في Buffers لتُستخدم بسرعة كل إطار.

  // مربع ثنائي الأبعاد (مثلثان = 6 نقاط) يغطي الشاشة بالكامل من -1 إلى +1 لرسم السماء
  const skyBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW
  );

  // مستوى أرضي أفقي مساحته 280×280 متر (-140 إلى +140) يتمركز حول (0,0,0) وتُزاح إحداثياته في الـ Shader عبر uGridOrigin
  const GRID_EXTENT = 140;
  const gridBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, gridBuf);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([
      -GRID_EXTENT, 0, -GRID_EXTENT,
       GRID_EXTENT, 0, -GRID_EXTENT,
       GRID_EXTENT, 0,  GRID_EXTENT,
      -GRID_EXTENT, 0, -GRID_EXTENT,
       GRID_EXTENT, 0,  GRID_EXTENT,
      -GRID_EXTENT, 0,  GRID_EXTENT,
    ]),
    gl.STATIC_DRAW
  );

  // 24 رأسًا (4 زوايا × 6 أوجه) لمكعب وحدة طول ضلعه 1 (من -0.5 إلى +0.5) عند نقطة الأصل.
  // نكرر النقاط لكل وجه حتى يحصل كل وجه على اتجاه عمودي (Normal) حاد ومستقل للإضاءة.
  const cubePositions = new Float32Array([
    // الوجه الأمامي (+Z)
    -0.5, -0.5,  0.5,   0.5, -0.5,  0.5,   0.5,  0.5,  0.5,  -0.5,  0.5,  0.5,
    // الوجه الخلفي (-Z)
     0.5, -0.5, -0.5,  -0.5, -0.5, -0.5,  -0.5,  0.5, -0.5,   0.5,  0.5, -0.5,
    // الوجه العلوي (+Y)
    -0.5,  0.5,  0.5,   0.5,  0.5,  0.5,   0.5,  0.5, -0.5,  -0.5,  0.5, -0.5,
    // الوجه السفلي (-Y)
    -0.5, -0.5, -0.5,   0.5, -0.5, -0.5,   0.5, -0.5,  0.5,  -0.5, -0.5,  0.5,
    // الوجه الأيمن (+X)
     0.5, -0.5,  0.5,   0.5, -0.5, -0.5,   0.5,  0.5, -0.5,   0.5,  0.5,  0.5,
    // الوجه الأيسر (-X)
    -0.5, -0.5, -0.5,  -0.5, -0.5,  0.5,  -0.5,  0.5,  0.5,  -0.5,  0.5, -0.5,
  ]);

  // المتجهات العمودية (Normals) لكل وجه من أوجه المكعب الستة (طول كل متجه = 1 في اتجاه الوجه)
  const cubeNormals = new Float32Array([
     0,  0,  1,   0,  0,  1,   0,  0,  1,   0,  0,  1, // أمام (+Z)
     0,  0, -1,   0,  0, -1,   0,  0, -1,   0,  0, -1, // خلف (-Z)
     0,  1,  0,   0,  1,  0,   0,  1,  0,   0,  1,  0, // أعلى (+Y)
     0, -1,  0,   0, -1,  0,   0, -1,  0,   0, -1,  0, // أسفل (-Y)
     1,  0,  0,   1,  0,  0,   1,  0,  0,   1,  0,  0, // يمين (+X)
    -1,  0,  0,  -1,  0,  0,  -1,  0,  0,  -1,  0,  0, // يسار (-X)
  ]);

  // 36 فهرسًا: كل وجه مربع يُقسم إلى مثلثين (3 نقاط × 2 مثلث × 6 أوجه = 36)
  const cubeIndices = new Uint16Array([
     0,  1,  2,   0,  2,  3, // الوجه 0
     4,  5,  6,   4,  6,  7, // الوجه 1
     8,  9, 10,   8, 10, 11, // الوجه 2
    12, 13, 14,  12, 14, 15, // الوجه 3
    16, 17, 18,  16, 18, 19, // الوجه 4
    20, 21, 22,  20, 22, 23, // الوجه 5
  ]);

  const cubePosBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, cubePosBuf);
  gl.bufferData(gl.ARRAY_BUFFER, cubePositions, gl.STATIC_DRAW);

  const cubeNormBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, cubeNormBuf);
  gl.bufferData(gl.ARRAY_BUFFER, cubeNormals, gl.STATIC_DRAW);

  const cubeIdxBuf = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, cubeIdxBuf);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, cubeIndices, gl.STATIC_DRAW);

  // حفظ مواقع الـ Attributes والـ Uniforms مرة واحدة عند البدء لتسريع الرسم في كل إطار
  const skyLoc = {
    aPos: gl.getAttribLocation(skyProgram, "aPos"),
    uSunOffset: gl.getUniformLocation(skyProgram, "uSunOffset"),
  };

  const gridLoc = {
    aPos: gl.getAttribLocation(gridProgram, "aPos"),
    uViewProj: gl.getUniformLocation(gridProgram, "uViewProj"),
    uGridOrigin: gl.getUniformLocation(gridProgram, "uGridOrigin"),
    uCamPos: gl.getUniformLocation(gridProgram, "uCamPos"),
    uFogColor: gl.getUniformLocation(gridProgram, "uFogColor"),
  };

  const meshLoc = {
    aPos: gl.getAttribLocation(meshProgram, "aPos"),
    aNormal: gl.getAttribLocation(meshProgram, "aNormal"),
    uModel: gl.getUniformLocation(meshProgram, "uModel"),
    uViewProj: gl.getUniformLocation(meshProgram, "uViewProj"),
    uColor: gl.getUniformLocation(meshProgram, "uColor"),
    uHighlight: gl.getUniformLocation(meshProgram, "uHighlight"),
    uEmissive: gl.getUniformLocation(meshProgram, "uEmissive"),
    uAlpha: gl.getUniformLocation(meshProgram, "uAlpha"),
    uUnlit: gl.getUniformLocation(meshProgram, "uUnlit"),
    uCamPos: gl.getUniformLocation(meshProgram, "uCamPos"),
    uFogColor: gl.getUniformLocation(meshProgram, "uFogColor"),
  };

  // =========================================================================
  // 5. حالة المحاكاة (وضعية الروبوت، الكاميرا، التحديد، والمدخلات النشطة)
  // =========================================================================
  const FOG_COLOR = [0.91, 0.96, 1.0]; // لون الضباب المطابق لأفق السماء (RGB)

  // موقع الروبوت وزوايا مفاصله (بالراديان) وحالة المشي ونسب تكبير كل مجموعة أجزاء
  const robotState = {
    x: 0,                  // موقع الروبوت أفقيًا (شرق/غرب)
    z: 0,                  // موقع الروبوت عمقيًا (أمام/خلف)
    groundY: 0,            // ارتفاع الأرض الحالية تحت الروبوت (0 للطريق، 0.12 للرصيف...)
    facingYaw: 0,          // زاوية اتجاه جسم الروبوت الحالية (0 = ينظر لـ +Z)
    targetFacingYaw: 0,    // الزاوية المستهدفة التي يلتف إليها الروبوت بسلاسة
    headYaw: 0,            // زاوية التفات الرأس يمينًا/يسارًا
    torsoTwist: 0,         // التواء الجذع أثناء المشي
    torsoLean: 0,          // ميل الجذع للأمام أثناء المشي
    rightArmAngle: 0,      // زاوية الكتف الأيمن
    leftArmAngle: 0,       // زاوية الكتف الأيسر
    rightElbowAngle: -0.18,// انحناء المرفق الأيمن الافتراضي (-0.18 راديان ≈ -10 درجات للراحة)
    leftElbowAngle: -0.18, // انحناء المرفق الأيسر الافتراضي
    rightLegAngle: 0,      // زاوية الفخذ الأيمن
    leftLegAngle: 0,       // زاوية الفخذ الأيسر
    rightKneeAngle: 0,     // زاوية ثني الركبة اليمنى
    leftKneeAngle: 0,      // زاوية ثني الركبة اليسرى
    walking: false,        // هل وضع المشي التلقائي مفعل؟
    returningToIdle: false,// هل الروبوت يعود تدريجيًا لوضع الوقوف الطبيعي؟
    walkPhase: 0,          // عداد طور دورة المشي (يزيد مع الحركة لتوليد موجات sin/cos)
    bobY: 0,               // ارتفاع الارتداد الرأسي البسيط للجسم أثناء الخطوة
    scale: {
      whole: 1.0,          // مقياس الروبوت بالكامل (1.0 = الحجم الطبيعي)
      head: 1.0,           // مقياس الرأس
      body: 1.0,           // مقياس الجذع
      arms: 1.0,           // مقياس الذراعين
      legs: 1.0,           // مقياس الساقين
    },
  };

  // يحدد أي جانب (أيسر "L" أو أيمن "R") يتحكم به المستخدم حاليًا للذراع والمرفق والساق
  const sideSelection = {
    arm: "R",
    elbow: "R",
    leg: "R",
  };

  // حالة الكاميرا المدارية (Spherical Orbit) مع التخميد السلس والقصور الذاتي وتتبع الروبوت وتأثير Parallax
  const cameraState = {
    yaw: 0.24,             // زاوية دوران الكاميرا حول الروبوت أفقيًا (بالراديان ≈ 13.7°)
    pitch: 0.19,           // زاوية ارتفاع الكاميرا عن الأرض (بالراديان ≈ 10.9°)
    dist: 8.2,             // المسافة بين الكاميرا والروبوت (8.2 متر)
    targetYaw: 0.24,       // الزاوية الأفقية المستهدفة (تتبعها الكاميرا بنعومة)
    targetPitch: 0.19,     // زاوية الارتفاع المستهدفة
    targetDist: 8.2,       // المسافة المستهدفة (تتغير بالسكرول أو القرص بإصبعين، بين 4.5 و 15.5)
    velYaw: 0,             // سرعة القصور الذاتي الأفقية بعد إفلات الماوس
    velPitch: 0,           // سرعة القصور الذاتي الرأسية
    followX: 0,            // إحداثي X الذي تتبعه الكاميرا بسلاسة خلف الروبوت
    followZ: 0,            // إحداثي Z الذي تتبعه الكاميرا
    parallaxYaw: 0,        // إزاحة أفقية خفيفة مع حركة الماوس
    parallaxPitch: 0,      // إزاحة رأسية خفيفة مع حركة الماوس
    targetParallaxYaw: 0,
    targetParallaxPitch: 0,
    currentEye: [0, 2, 8], // الموضع الفعلي لعين الكاميرا في الإطار الحالي
    currentViewProj: mat4Identity(), // مصفوفة الكاميرا × الإسقاط الحالية (تُستخدم في الـ Raycasting)
  };

  // تخزين الجزء المُمرر عليه بالماوس أو المحدد بالنقر، بالإضافة لمصفوفات العكس لاختبار التصادم مع الشعاع
  const pickState = {
    hoveredId: null,
    selectedId: null,
    hitBoxes: [],
  };

  // الأزرار المضغوطة حاليًا، متجه سحب الـ D-Pad، ومفاتيح الكيبورد المضغوطة
  const activeHolds = new Set();
  const dpadSwipe = { x: 0, y: 0, active: false };
  const activeKeys = new Set();

  /** تحوّل كود اللون الست عشري (مثل "#2563eb") إلى مصفوفة [r, g, b] بين 0 و 1. */
  function hexRgb(hex) {
    const clean = hex.replace("#", "");
    const n = parseInt(clean, 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  // =========================================================================
  // 6. البيئة ثلاثية الأبعاد الثابتة وتسجيل العقبات للتصادم
  // =========================================================================
  const envBoxes = [];   // جميع مكعبات البيئة المحسوبة مسبقًا للرسم في كل إطار
  const obstacles = [];  // مستطيلات التصادم ثنائية الأبعاد (على مستوى XZ) لمنع اختراق الروبوت للعوائق

  /** تسجّل صندوق تصادم ثنائي الأبعاد مركزه (cx, cz) وأبعاده (sx, sz). */
  function addObstacle(cx, cz, sx, sz) {
    obstacles.push({
      minX: cx - sx * 0.5,
      maxX: cx + sx * 0.5,
      minZ: cz - sz * 0.5,
      maxZ: cz + sz * 0.5,
    });
  }

  /** تحسب مصفوفة التحويل لصندوق ثابت في البيئة وتضيفه لقائمة الرسم. */
  function addEnvBox(x, y, z, sx, sy, sz, hex, emissive = 0, ry = 0) {
    let m = mat4Identity();
    m = mat4Translate(m, x, y, z);
    if (ry !== 0) m = mat4RotateY(m, ry);
    m = mat4Scale(m, sx, sy, sz);
    envBoxes.push({ model: m, color: hexRgb(hex), emissive });
  }

  /** تبني الحيّ السكني بالكامل: الشوارع، ممرات المشاة، الأرصفة، الحديقة، البيوت، المحلات، السيارات، الأشجار، والمصابيح. */
  function buildNeighborhoodStreet() {
    // الطريق الأسفلتي الرئيسي الممتد شرقًا وغربًا
    addEnvBox(0, 0.008, 0.55, 160, 0.016, 5.2, "#1E232A");

    // شارعان فرعيان متقاطعان عند x = -17.5 و x = +17.5 مع الخطوط المتقطعة وخطوط العبور
    for (const roadX of [-17.5, 17.5]) {
      addEnvBox(roadX, 0.007, 0.55, 4.6, 0.014, 132, "#1E232A");

      for (let lz = -60; lz <= 60; lz += 3.2) {
        if (lz > -2.8 && lz < 3.9) continue;
        addEnvBox(roadX, 0.022, lz, 0.18, 0.010, 1.7, "#FFFFFF", 0.14);
      }

      for (const side of [-1, 1]) {
        addEnvBox(roadX + side * 2.08, 0.022, -33.5, 0.10, 0.010, 62, "#FFFFFF", 0.14);
        addEnvBox(roadX + side * 2.08, 0.022,  34.6, 0.10, 0.010, 62, "#FFFFFF", 0.14);
      }

      for (let cx = roadX - 1.65; cx <= roadX + 1.65; cx += 0.66) {
        addEnvBox(cx, 0.022, -2.55, 0.32, 0.010, 1.15, "#FFFFFF", 0.14);
        addEnvBox(cx, 0.022,  3.65, 0.32, 0.010, 1.15, "#FFFFFF", 0.14);
      }
    }

    const roadSegments = [
      { cx: -49.9, len: 60.2 },
      { cx:   0.0, len: 30.4 },
      { cx:  49.9, len: 60.2 },
    ];
    for (const seg of roadSegments) {
      addEnvBox(seg.cx, 0.022, -1.82, seg.len, 0.010, 0.10, "#FFFFFF", 0.14);
      addEnvBox(seg.cx, 0.022,  2.92, seg.len, 0.010, 0.10, "#FFFFFF", 0.14);
    }

    for (let lx = -72; lx <= 72; lx += 3.2) {
      if (Math.abs(lx + 17.5) < 2.6 || Math.abs(lx - 17.5) < 2.6) continue;
      addEnvBox(lx, 0.022, 0.55, 1.80, 0.010, 0.18, "#FFFFFF", 0.14);
    }

    for (let cz = -1.3; cz <= 2.4; cz += 0.72) {
      addEnvBox( -7.4, 0.022, cz, 1.35, 0.010, 0.34, "#FFFFFF", 0.14);
      addEnvBox(  7.4, 0.022, cz, 1.35, 0.010, 0.34, "#FFFFFF", 0.14);
      addEnvBox(-14.6, 0.022, cz, 1.15, 0.010, 0.34, "#FFFFFF", 0.14);
      addEnvBox( 14.6, 0.022, cz, 1.15, 0.010, 0.34, "#FFFFFF", 0.14);
      addEnvBox(-20.4, 0.022, cz, 1.15, 0.010, 0.34, "#FFFFFF", 0.14);
      addEnvBox( 20.4, 0.022, cz, 1.15, 0.010, 0.34, "#FFFFFF", 0.14);
    }

    for (const seg of roadSegments) {

      addEnvBox(seg.cx, 0.06, -3.55, seg.len, 0.12, 3.0, "#F5F1E8");
      addEnvBox(seg.cx, 0.075, -2.06, seg.len, 0.15, 0.22, "#E6E0D6");

      addEnvBox(seg.cx, 0.05, 4.45, seg.len, 0.10, 2.5, "#F5F1E8");
      addEnvBox(seg.cx, 0.065, 3.20, seg.len, 0.13, 0.22, "#E6E0D6");

      addEnvBox(seg.cx, 0.03, -8.8, seg.len, 0.06, 7.6, "#D9F2D0");
    }

    for (const roadX of [-17.5, 17.5]) {
      for (const side of [-1, 1]) {
        const sx = roadX + side * 2.95;
        addEnvBox(sx, 0.05, -26.0, 1.3, 0.10, 42.0, "#F5F1E8");
        addEnvBox(sx, 0.05,  26.8, 1.3, 0.10, 42.0, "#F5F1E8");
      }
    }

    addEnvBox(0.5, 0.025, 10.2, 29.8, 0.05, 8.9, "#D5F2C9");

    addEnvBox(0.5, 0.038, 10.0, 2.2, 0.04, 8.6, "#F4EFE6");
    addEnvBox(0.5, 0.038, 9.8, 18.0, 0.04, 2.0, "#F4EFE6");

    addObstacle(0.5, 9.8, 2.5, 2.5);
    addEnvBox(0.5, 0.22, 9.8, 2.4, 0.36, 2.4, "#E2E8F0");
    addEnvBox(0.5, 0.38, 9.8, 2.0, 0.12, 2.0, "#67E8F9", 0.22);
    addEnvBox(0.5, 0.68, 9.8, 0.65, 0.56, 0.65, "#CBD5E1");
    addEnvBox(0.5, 0.96, 9.8, 1.05, 0.14, 1.05, "#E2E8F0");
    addEnvBox(0.5, 1.12, 9.8, 0.34, 0.22, 0.34, "#7DD3FC", 0.28);

    const flowerSpots = [
      [-3.8, 7.3, "#F9A8D4"], [-2.8, 7.3, "#FDE047"],
      [ 4.2, 7.3, "#C4B5FD"], [ 5.2, 7.3, "#F9A8D4"],
      [-3.8, 12.2, "#FDE047"], [ 4.6, 12.2, "#7DD3FC"],
    ];
    for (const [fx, fz, fHex] of flowerSpots) {
      addObstacle(fx, fz, 0.95, 0.65);
      addEnvBox(fx, 0.14, fz, 0.95, 0.20, 0.65, "#86EFAC");
      addEnvBox(fx, 0.28, fz, 0.72, 0.14, 0.42, fHex, 0.06);
    }

    // دالة مساعدة لبناء منزل سكني مع قاعدة، سقف متدرج، مدخنة، باب، ونوافذ على الجهات الأربع
    function addHouse(cx, cz, width, height, depth, wallHex, roofHex, doorHex, facing = 1, trimHex = "#FFFFFF") {
      addObstacle(cx, cz, width + 0.4, depth + 0.6);

      addEnvBox(cx, 0.15, cz, width + 0.3, 0.3, depth + 0.3, "#E5E7EB");
      addEnvBox(cx, 0.3 + height * 0.5, cz, width, height, depth, wallHex);
      addEnvBox(cx, 0.3 + height + 0.22, cz, width + 0.45, 0.44, depth + 0.45, roofHex);
      addEnvBox(cx, 0.3 + height + 0.62, cz, width * 0.72, 0.40, depth * 0.72, roofHex);
      addEnvBox(cx, 0.3 + height + 0.96, cz, width * 0.42, 0.30, depth * 0.42, roofHex);
      addEnvBox(cx + width * 0.26, 0.3 + height + 0.9, cz - facing * depth * 0.16, 0.45, 1.0, 0.45, "#E8C5B0");

      const fz = cz + facing * (depth * 0.5 + 0.04);
      addEnvBox(cx, 0.3 + 0.9, fz, 0.9, 1.8, 0.08, doorHex);
      addEnvBox(cx, 0.18, cz + facing * (depth * 0.5 + 0.38), 1.45, 0.16, 0.65, "#EDE9E0");
      addEnvBox(cx, 0.3 + 1.98, cz + facing * (depth * 0.5 + 0.34), 1.45, 0.14, 0.68, roofHex);

      const wxOff = width * 0.31;
      for (const side of [-1, 1]) {
        const wx = cx + side * wxOff;
        const wy = 0.3 + height * 0.56;
        addEnvBox(wx, wy, fz, 0.94, 0.94, 0.07, trimHex);
        addEnvBox(wx, wy, fz + facing * 0.02, 0.74, 0.74, 0.06, "#BAE6FD", 0.08);
      }

      const bz = cz - facing * (depth * 0.5 + 0.04);
      for (const side of [-1, 1]) {
        const wx = cx + side * wxOff;
        const wy = 0.3 + height * 0.56;
        addEnvBox(wx, wy, bz, 0.90, 0.90, 0.07, trimHex);
        addEnvBox(wx, wy, bz - facing * 0.02, 0.70, 0.70, 0.06, "#BAE6FD", 0.06);
      }

      for (const sideX of [-1, 1]) {
        const sx = cx + sideX * (width * 0.5 + 0.04);
        const wy = 0.3 + height * 0.56;
        addEnvBox(sx, wy, cz, 0.07, 0.92, 0.96, trimHex);
        addEnvBox(sx + sideX * 0.02, wy, cz, 0.06, 0.72, 0.76, "#BAE6FD", 0.06);
      }

      if (height >= 3.2) {
        addEnvBox(cx, 0.3 + height * 0.78, fz, 1.05, 0.75, 0.07, trimHex);
        addEnvBox(cx, 0.3 + height * 0.78, fz + facing * 0.02, 0.85, 0.55, 0.06, "#BAE6FD", 0.08);
      }
    }

    // دالة مساعدة لبناء محل تجاري مع لافتة مضيئة، مظلة مخططة، وواجهات زجاجية
    function addShop(cx, cz, width, height, depth, wallHex, awningA, awningB, signHex, facing = 1) {
      addObstacle(cx, cz, width + 0.4, depth + 0.7);
      addEnvBox(cx, 0.15, cz, width + 0.3, 0.3, depth + 0.3, "#E2E8F0");
      addEnvBox(cx, 0.3 + height * 0.5, cz, width, height, depth, wallHex);

      addEnvBox(cx, 0.3 + height + 0.16, cz, width + 0.25, 0.32, depth + 0.25, "#FFFFFF");

      const fz = cz + facing * (depth * 0.5 + 0.04);

      addEnvBox(cx, 0.3 + height + 0.18, fz + facing * 0.12, width * 0.68, 0.46, 0.14, signHex, 0.16);

      const numStripes = 6;
      const stripeW = (width * 0.92) / numStripes;
      for (let i = 0; i < numStripes; i++) {
        const sx = cx - width * 0.46 + stripeW * (i + 0.5);
        addEnvBox(
          sx,
          0.3 + 2.05,
          cz + facing * (depth * 0.5 + 0.42),
          stripeW * 0.96,
          0.22,
          0.84,
          i % 2 === 0 ? awningA : awningB
        );
      }

      addEnvBox(cx, 0.3 + 0.92, fz, 0.95, 1.84, 0.08, "#93C5FD", 0.10);
      for (const side of [-1, 1]) {
        const wx = cx + side * (width * 0.30);
        addEnvBox(wx, 0.3 + 1.05, fz, width * 0.28, 1.25, 0.07, "#FFFFFF");
        addEnvBox(wx, 0.3 + 1.05, fz + facing * 0.02, width * 0.23, 1.05, 0.06, "#BAE6FD", 0.12);
      }

      const bz = cz - facing * (depth * 0.5 + 0.04);
      for (const side of [-1, 1]) {
        addEnvBox(cx + side * (width * 0.28), 0.3 + height * 0.55, bz, 0.9, 0.85, 0.07, "#FFFFFF");
        addEnvBox(cx + side * (width * 0.28), 0.3 + height * 0.55, bz - facing * 0.02, 0.7, 0.65, 0.06, "#BAE6FD", 0.06);
      }
      for (const sideX of [-1, 1]) {
        const sx = cx + sideX * (width * 0.5 + 0.04);
        addEnvBox(sx, 0.3 + height * 0.55, cz, 0.07, 0.85, 1.0, "#FFFFFF");
        addEnvBox(sx + sideX * 0.02, 0.3 + height * 0.55, cz, 0.06, 0.65, 0.8, "#BAE6FD", 0.06);
      }
    }

    addShop(-11.8, -8.0, 4.6, 3.2, 3.6, "#FFF6E5", "#F97316", "#FFFFFF", "#FDBA74", 1);
    addHouse( -5.4, -7.8, 4.4, 3.0, 3.6, "#FFF9ED", "#F5A68E", "#E6A15C", 1);
    addHouse(  0.8, -8.3, 4.8, 3.5, 3.8, "#EBF5FF", "#F6C28B", "#7ED6B9", 1);
    addHouse(  7.2, -7.9, 4.2, 2.9, 3.5, "#F1FAEE", "#9CC2E6", "#F2B58A", 1);
    addShop( 12.6, -8.0, 4.2, 3.1, 3.6, "#EAF9F1", "#38BDF8", "#FFFFFF", "#6EE7B7", 1);

    for (const tx of [-12.8, -10.8]) {
      addObstacle(tx, -3.9, 0.85, 0.85);
      addEnvBox(tx, 0.42, -3.9, 0.10, 0.62, 0.10, "#94A3B8");
      addEnvBox(tx, 0.74, -3.9, 0.72, 0.08, 0.72, "#FFFFFF");
      addEnvBox(tx, 1.38, -3.9, 0.06, 1.25, 0.06, "#CBD5E1");
      addEnvBox(tx, 2.02, -3.9, 1.15, 0.16, 1.15, "#FDA4AF");
    }

    addHouse(-23.2, -8.1, 4.4, 3.1, 3.6, "#FCEFF4", "#A6C8E8", "#E6B07E", 1);
    addHouse(-29.8, -8.3, 4.6, 3.3, 3.7, "#FFF9ED", "#F5A68E", "#7ED6B9", 1);
    addShop( -36.5, -8.2, 4.5, 3.2, 3.6, "#EEF2FF", "#60A5FA", "#FFFFFF", "#93C5FD", 1);

    addHouse( 23.2, -8.0, 4.5, 3.2, 3.6, "#FFF7E8", "#F4B09A", "#86D2B8", 1);
    addHouse( 29.8, -8.3, 4.6, 3.0, 3.6, "#EBF5FF", "#9CC2E6", "#E6A15C", 1);
    addShop(  36.5, -8.1, 4.4, 3.3, 3.6, "#FDF2F8", "#F472B6", "#FFFFFF", "#F9A8D4", 1);

    addShop( -11.4, 18.0, 4.6, 3.2, 3.6, "#EEF6FF", "#60A5FA", "#FFFFFF", "#7DD3FC", -1);
    addHouse( -4.8, 18.4, 4.4, 3.1, 3.5, "#EDF6FF", "#F4B09A", "#E6A15C", -1);
    addHouse(  1.6, 18.6, 4.6, 3.4, 3.6, "#FFF8EC", "#9CC2E6", "#86D2B8", -1);
    addHouse(  8.0, 18.3, 4.3, 3.0, 3.5, "#F1FAEE", "#F6C28B", "#F2B58A", -1);
    addShop(  13.4, 18.1, 4.2, 3.1, 3.6, "#FFF4E6", "#FB923C", "#FFFFFF", "#FDBA74", -1);

    addHouse(-23.2, 11.4, 4.4, 3.0, 3.5, "#FFF9ED", "#9CC2E6", "#E6A15C", -1);
    addHouse(-29.8, 11.6, 4.5, 3.2, 3.6, "#EAF9F1", "#F5A68E", "#7ED6B9", -1);
    addHouse( 23.2, 11.4, 4.4, 3.1, 3.5, "#FCEFF4", "#A6C8E8", "#86D2B8", -1);
    addHouse( 29.8, 11.6, 4.6, 3.3, 3.6, "#FFF8EC", "#F6C28B", "#E6A15C", -1);

    addObstacle(9.2, 4.6, 2.3, 1.0);
    addEnvBox(8.2, 1.15, 4.85, 0.10, 2.2, 0.10, "#94A3B8");
    addEnvBox(10.2, 1.15, 4.85, 0.10, 2.2, 0.10, "#94A3B8");
    addEnvBox(9.2, 2.25, 4.55, 2.3, 0.12, 1.15, "#60A5FA");
    addEnvBox(9.2, 0.42, 4.72, 1.5, 0.10, 0.42, "#E0A96D");
    addEnvBox(7.7, 1.35, 3.75, 0.08, 2.6, 0.08, "#64748B");
    addEnvBox(7.7, 2.55, 3.75, 0.48, 0.48, 0.10, "#FACC15", 0.15);

    // دالة مساعدة لبناء سيارة متوقفة بهيكل ومقصورة وزجاج أمامي وخلفي و4 عجلات ومصابيح
    function addParkedCar(cx, cz, bodyHex, dirX = 1) {
      addObstacle(cx, cz, 2.15, 1.05);

      addEnvBox(cx, 0.36, cz, 2.1, 0.42, 1.0, bodyHex);

      addEnvBox(cx - dirX * 0.12, 0.72, cz, 1.15, 0.36, 0.88, "#FFFFFF");

      addEnvBox(cx + dirX * 0.48, 0.71, cz, 0.08, 0.26, 0.76, "#7DD3FC", 0.10);
      addEnvBox(cx - dirX * 0.71, 0.71, cz, 0.08, 0.26, 0.76, "#7DD3FC", 0.10);

      for (const wx of [-0.65, 0.65]) {
        for (const wz of [-0.46, 0.46]) {
          addEnvBox(cx + wx, 0.16, cz + wz, 0.34, 0.30, 0.14, "#334155");
        }
      }

      for (const lz of [-0.32, 0.32]) {
        addEnvBox(cx + dirX * 1.06, 0.38, cz + lz, 0.06, 0.14, 0.20, "#FEF08A", 0.42);
        addEnvBox(cx - dirX * 1.06, 0.38, cz + lz, 0.06, 0.14, 0.20, "#F87171", 0.30);
      }
    }

    addParkedCar(-11.4, -0.85, "#60A5FA",  1);
    addParkedCar( 11.4,  1.95, "#FDBA74", -1);
    addParkedCar(-26.0,  1.95, "#6EE7B7",  1);
    addParkedCar( 26.2, -0.85, "#FDA4AF", -1);

    // دالة مساعدة لبناء عمود إشارة مرور بثلاث إضاءات (أحمر، أصفر، أخضر) عند التقاطعات
    function addTrafficLight(lx, lz) {
      addObstacle(lx, lz, 0.35, 0.35);
      addEnvBox(lx, 1.45, lz, 0.12, 2.8, 0.12, "#64748B");
      addEnvBox(lx, 2.65, lz, 0.26, 0.72, 0.26, "#334155");
      addEnvBox(lx, 2.86, lz + 0.14, 0.14, 0.14, 0.04, "#F87171", 0.45);
      addEnvBox(lx, 2.65, lz + 0.14, 0.14, 0.14, 0.04, "#FACC15", 0.45);
      addEnvBox(lx, 2.44, lz + 0.14, 0.14, 0.14, 0.04, "#4ADE80", 0.45);
    }

    addTrafficLight(-14.7, -2.25);
    addTrafficLight(-14.7,  3.35);
    addTrafficLight( 14.7, -2.25);
    addTrafficLight( 14.7,  3.35);

    // دالة مساعدة لبناء شجرة بطبقتين من الأوراق وجذع مسجل كعائق للتصادم
    function addTree(tx, tz, scale = 1.0) {
      addObstacle(tx, tz, 0.42 * scale, 0.42 * scale);
      addEnvBox(tx, 0.7 * scale, tz, 0.32 * scale, 1.4 * scale, 0.32 * scale, "#C99E72");
      addEnvBox(tx, 1.75 * scale, tz, 1.45 * scale, 1.15 * scale, 1.45 * scale, "#7CE39B");
      addEnvBox(tx, 2.45 * scale, tz, 1.05 * scale, 0.85 * scale, 1.05 * scale, "#9CF0B4");
    }

    addTree(-8.6, -4.6, 1.05);
    addTree(-2.5, -5.0, 0.95);
    addTree( 4.0, -5.0, 1.0);
    addTree( 9.8, -4.6, 1.02);
    addTree(-20.8, -4.8, 1.05);
    addTree( 20.8, -4.8, 1.05);

    addTree( -8.8,  9.2, 1.05);
    addTree( 11.4,  9.4, 1.05);
    addTree(-14.2, 12.8, 1.0);
    addTree( 14.2, 12.8, 1.0);
    addTree(-20.8,  6.2, 1.02);
    addTree( 20.8,  6.2, 1.02);

    // دالة مساعدة لبناء عمود إنارة شارع بمصباح دافئ متوهج
    function addLamp(lx, lz, dirZ = 1) {
      addObstacle(lx, lz, 0.42, 0.42);
      addEnvBox(lx, 0.18, lz, 0.30, 0.20, 0.30, "#CBD5E1");
      addEnvBox(lx, 1.85, lz, 0.11, 3.30, 0.11, "#CBD5E1");
      addEnvBox(lx, 3.45, lz + dirZ * 0.18, 0.10, 0.10, 0.44, "#CBD5E1");
      addEnvBox(lx, 3.30, lz + dirZ * 0.34, 0.28, 0.26, 0.28, "#FEF08A", 0.38);
    }

    for (const lx of [-24.0, -10.2, -4.2, 4.2, 10.2, 24.0]) {
      addLamp(lx, -2.55, 1);
    }
    for (const lx of [-24.0, -12.6, -6.8, 6.8, 12.6, 24.0]) {
      addLamp(lx, 3.55, -1);
    }

    // دالة مساعدة لبناء مقعد حديقة خشبي بأرجل معدنية
    function addBench(bx, bz, facingZ = 1) {
      addObstacle(bx, bz, 1.35, 0.55);
      addEnvBox(bx, 0.36, bz, 1.3, 0.08, 0.45, "#E0A96D");
      addEnvBox(bx, 0.68, bz - facingZ * 0.19, 1.3, 0.38, 0.08, "#E0A96D");
      addEnvBox(bx - 0.55, 0.24, bz, 0.09, 0.24, 0.42, "#94A3B8");
      addEnvBox(bx + 0.55, 0.24, bz, 0.09, 0.24, 0.42, "#94A3B8");
    }

    addBench(-2.2, -2.85,  1);
    addBench(-2.6,  9.8,  -1);
    addBench( 3.6,  9.8,  -1);

    addObstacle(13.8, -2.55, 0.35, 0.35);
    addEnvBox(13.8, 0.32, -2.55, 0.22, 0.48, 0.22, "#F87171");
    addEnvBox(13.8, 0.58, -2.55, 0.28, 0.10, 0.28, "#FCA5A5");

    for (const fenceX of [-8.6, 4.0]) {
      addObstacle(fenceX, -7.2, 1.25, 0.25);
      for (let fx = fenceX - 0.5; fx <= fenceX + 0.5; fx += 0.28) {
        addEnvBox(fx, 0.42, -7.2, 0.10, 0.62, 0.07, "#FFFFFF");
      }
      addEnvBox(fenceX, 0.48, -7.2, 1.2, 0.08, 0.06, "#FFFFFF");
    }
  }

  // بناء البيئة السكنية الثابتة ومربعات التصادم مرة واحدة عند التشغيل
  buildNeighborhoodStreet();

  // =========================================================================
  // 7. رسم المجسمات وبناء الروبوت الهرمي المفصلي (Hierarchical Robot)
  // =========================================================================

  /**
   * ترسم مكعب وحدة واحد محوّل بمصفوفة `modelMatrix` مع خيارات المادة واللمعان.
   * إذا تم تمرير `pickMeta`، يتم حفظ معكوس المصفوفة لاختبار النقر بالماوس (Raycasting).
   */
  function drawMeshBox(modelMatrix, colorRgb, options = {}) {
    const {
      highlight = 0,
      emissive = 0,
      alpha = 1,
      unlit = 0,
      pickMeta = null,
    } = options;

    gl.uniformMatrix4fv(meshLoc.uModel, false, modelMatrix);
    gl.uniform3fv(meshLoc.uColor, colorRgb);
    gl.uniform1f(meshLoc.uHighlight, highlight);
    gl.uniform1f(meshLoc.uEmissive, emissive);
    gl.uniform1f(meshLoc.uAlpha, alpha);
    gl.uniform1f(meshLoc.uUnlit, unlit);

    gl.drawElements(gl.TRIANGLES, 36, gl.UNSIGNED_SHORT, 0);

    if (pickMeta) {
      const invModel = mat4Invert(modelMatrix);
      if (invModel) {
        pickState.hitBoxes.push({
          id: pickMeta.id,
          label: pickMeta.label,
          group: pickMeta.group,
          side: pickMeta.side || null,
          invModel,
        });
      }
    }
  }

  /** تُرجع نسبة التمييز الأزرق للجزء (0.36 عند التحديد بالنقر، 0.20 عند تمرير الماوس، 0.0 في الوضع العادي). */
  function partHighlight(partId) {
    if (pickState.selectedId === partId) return 0.36;
    if (pickState.hoveredId === partId) return 0.20;
    return 0.0;
  }

  // لوحة ألوان خامات الروبوت
  const COL_ARMOR_WHITE = hexRgb("#F4F7FC");
  const COL_ARMOR_SOFT  = hexRgb("#E5ECF6");
  const COL_ACCENT_BLUE = hexRgb("#6BB8FF");
  const COL_CYAN_GLOW   = hexRgb("#38D9F5");
  const COL_JOINT_WARM  = hexRgb("#FBBF77");
  const COL_VISOR_SLATE = hexRgb("#4C6682");
  const COL_JOINT_METAL = hexRgb("#CBD5E1");

  /**
   * ترسم الروبوت بشكل هرمي: الجذر -> الحوض والجذع -> الرأس -> الذراعان -> الساقان.
   * كل مفصل يرث مصفوفة التحويل من المفصل الأب لتحقيق حركة مفصلية مترابطة.
   */
  function drawRobot() {
    // تفريغ مصفوفات الالتقاط من الإطار السابق قبل إعادة بنائها بالوضع الحالي
    pickState.hitBoxes.length = 0;

    const sWhole = robotState.scale.whole;
    const sHead  = robotState.scale.head;
    const sBody  = robotState.scale.body;
    const sArms  = robotState.scale.arms;
    const sLegs  = robotState.scale.legs;

    // المصفوفة الجذر: موضع الروبوت في العالم (مع ارتفاع الأرضية والاهتزاز)، زاوية الاتجاه، والحجم الكلي
    let root = mat4Identity();
    root = mat4Translate(root, robotState.x, robotState.groundY + robotState.bobY, robotState.z);
    root = mat4RotateY(root, robotState.facingYaw);
    root = mat4Scale(root, sWhole, sWhole, sWhole);

    // حساب ارتفاع الحوض من أطوال أجزاء الساق حتى تبقى القدمان ملامستين للأرض دائمًا
    // الفخذ 0.42م + الساق 0.40م + القدم 0.14م + خلوص مفصل 0.06م = 1.02م إجمالي ارتفاع الحوض
    const thighLen = 0.42 * sLegs;
    const shinLen  = 0.40 * sLegs;
    const footH    = 0.14 * sLegs;
    const hipY     = thighLen + shinLen + footH + 0.06 * sLegs;

    // محور الجزء العلوي عند الخصر: يطبق التواء الجذع (Y) والميل للأمام (X)
    let bodyRoot = mat4Translate(root, 0, hipY, 0);
    bodyRoot = mat4RotateY(bodyRoot, robotState.torsoTwist);
    bodyRoot = mat4RotateX(bodyRoot, robotState.torsoLean);

    const bodyHeight = 1.04 * sBody;
    const shoulderY  = bodyHeight - 0.16 * sBody;
    const neckY      = bodyHeight + 0.08 * sBody;

    const bodyPick = { id: "body", label: "Body", group: "body" };
    const bodyHl = partHighlight("body");

    let mPelvis = mat4Translate(root, 0, hipY - 0.04, 0);
    mPelvis = mat4Scale(mPelvis, 0.72 * sBody, 0.22, 0.44 * sBody);
    drawMeshBox(mPelvis, COL_ARMOR_SOFT, { highlight: bodyHl, pickMeta: bodyPick });

    let mWaist = mat4Translate(bodyRoot, 0, 0.10, 0);
    mWaist = mat4Scale(mWaist, 0.56 * sBody, 0.14, 0.36 * sBody);
    drawMeshBox(mWaist, COL_JOINT_METAL, { highlight: bodyHl, pickMeta: bodyPick });

    const torsoCenterY = 0.16 + bodyHeight * 0.44;
    let mTorso = mat4Translate(bodyRoot, 0, torsoCenterY, 0);
    mTorso = mat4Scale(mTorso, 0.96 * sBody, bodyHeight * 0.82, 0.56 * sBody);
    drawMeshBox(mTorso, COL_ARMOR_WHITE, { highlight: bodyHl, pickMeta: bodyPick });

    let mChest = mat4Translate(bodyRoot, 0, torsoCenterY + 0.08 * sBody, 0.29 * sBody);
    mChest = mat4Scale(mChest, 0.66 * sBody, 0.42 * sBody, 0.07);
    drawMeshBox(mChest, COL_ACCENT_BLUE, { highlight: bodyHl, pickMeta: bodyPick });

    let mCore = mat4Translate(bodyRoot, 0, torsoCenterY + 0.10 * sBody, 0.33 * sBody);
    mCore = mat4Scale(mCore, 0.22 * sBody, 0.22 * sBody, 0.05);
    drawMeshBox(mCore, COL_CYAN_GLOW, { highlight: bodyHl, emissive: 0.45, pickMeta: bodyPick });

    let mNeck = mat4Translate(bodyRoot, 0, neckY, 0);
    mNeck = mat4Scale(mNeck, 0.24 * sBody, 0.18, 0.24 * sBody);
    drawMeshBox(mNeck, COL_JOINT_WARM, { highlight: bodyHl, pickMeta: bodyPick });

    // --- مجموعة الرأس (تدور حول الرقبة بزاوية headYaw) ---
    const headPick = { id: "head", label: "Head", group: "head" };
    const headHl = partHighlight("head");

    let headPivot = mat4Translate(bodyRoot, 0, neckY + 0.08, 0);
    headPivot = mat4RotateY(headPivot, robotState.headYaw);

    const headH = 0.64 * sHead;
    const headW = 0.72 * sHead;
    const headD = 0.60 * sHead;
    let mHead = mat4Translate(headPivot, 0, headH * 0.5 + 0.04, 0);
    mHead = mat4Scale(mHead, headW, headH, headD);
    drawMeshBox(mHead, COL_ARMOR_WHITE, { highlight: headHl, pickMeta: headPick });

    let mVisor = mat4Translate(headPivot, 0, headH * 0.54 + 0.04, headD * 0.5 + 0.015);
    mVisor = mat4Scale(mVisor, headW * 0.80, headH * 0.34, 0.06);
    drawMeshBox(mVisor, COL_VISOR_SLATE, { highlight: headHl, pickMeta: headPick });

    for (const side of [-1, 1]) {
      let mEye = mat4Translate(
        headPivot,
        side * headW * 0.18,
        headH * 0.54 + 0.04,
        headD * 0.5 + 0.05
      );
      mEye = mat4Scale(mEye, 0.12 * sHead, 0.12 * sHead, 0.04);
      drawMeshBox(mEye, COL_CYAN_GLOW, { highlight: headHl, emissive: 0.55, pickMeta: headPick });

      let mEar = mat4Translate(headPivot, side * (headW * 0.5 + 0.045), headH * 0.5 + 0.04, 0);
      mEar = mat4Scale(mEar, 0.09 * sHead, 0.24 * sHead, 0.24 * sHead);
      drawMeshBox(mEar, COL_ACCENT_BLUE, { highlight: headHl, pickMeta: headPick });
    }

    let mAntStem = mat4Translate(headPivot, 0, headH + 0.14, 0);
    mAntStem = mat4Scale(mAntStem, 0.06, 0.22 * sHead, 0.06);
    drawMeshBox(mAntStem, COL_JOINT_METAL, { highlight: headHl, pickMeta: headPick });

    let mAntTip = mat4Translate(headPivot, 0, headH + 0.14 + 0.14 * sHead, 0);
    mAntTip = mat4Scale(mAntTip, 0.13 * sHead, 0.13 * sHead, 0.13 * sHead);
    drawMeshBox(mAntTip, COL_CYAN_GLOW, { highlight: headHl, emissive: 0.55, pickMeta: headPick });

    // --- سلسلة الذراع الهرمية: مفصل الكتف -> العضد -> مفصل المرفق -> الساعد -> اليد ---
    function drawArmChain(sideChar, signX, shoulderAngle, elbowAngle) {
      const armId = sideChar === "R" ? "right-arm" : "left-arm";
      const armLabel = sideChar === "R" ? "Right Arm" : "Left Arm";
      const elbowId = sideChar === "R" ? "right-elbow" : "left-elbow";
      const elbowLabel = sideChar === "R" ? "Right Elbow" : "Left Elbow";

      const armPick = { id: armId, label: armLabel, group: "arm", side: sideChar };
      const elbowPick = { id: elbowId, label: elbowLabel, group: "elbow", side: sideChar };
      const armHl = partHighlight(armId);
      const elbowHl = partHighlight(elbowId);

      const shoulderX = signX * (0.48 * sBody + 0.17 * sArms);
      let shoulderPivot = mat4Translate(bodyRoot, shoulderX, shoulderY, 0);
      shoulderPivot = mat4RotateX(shoulderPivot, shoulderAngle);

      let mShoulderPad = mat4Scale(shoulderPivot, 0.26 * sArms, 0.22 * sArms, 0.28 * sArms);
      drawMeshBox(mShoulderPad, COL_ACCENT_BLUE, { highlight: armHl, pickMeta: armPick });

      const upperLen = 0.46 * sArms;
      let mUpperArm = mat4Translate(shoulderPivot, 0, -upperLen * 0.5 - 0.06 * sArms, 0);
      mUpperArm = mat4Scale(mUpperArm, 0.22 * sArms, upperLen, 0.22 * sArms);
      drawMeshBox(mUpperArm, COL_ARMOR_WHITE, { highlight: armHl, pickMeta: armPick });

      const elbowY = -upperLen - 0.09 * sArms;
      let elbowPivot = mat4Translate(shoulderPivot, 0, elbowY, 0);
      elbowPivot = mat4RotateX(elbowPivot, elbowAngle);

      let mElbowJoint = mat4Scale(elbowPivot, 0.20 * sArms, 0.16 * sArms, 0.20 * sArms);
      drawMeshBox(mElbowJoint, COL_JOINT_WARM, { highlight: elbowHl, pickMeta: elbowPick });

      const foreLen = 0.44 * sArms;
      let mForearm = mat4Translate(elbowPivot, 0, -foreLen * 0.5 - 0.05 * sArms, 0);
      mForearm = mat4Scale(mForearm, 0.20 * sArms, foreLen, 0.20 * sArms);
      drawMeshBox(mForearm, COL_ARMOR_SOFT, { highlight: elbowHl, pickMeta: elbowPick });

      let mHand = mat4Translate(elbowPivot, 0, -foreLen - 0.13 * sArms, 0);
      mHand = mat4Scale(mHand, 0.22 * sArms, 0.18 * sArms, 0.22 * sArms);
      drawMeshBox(mHand, COL_ACCENT_BLUE, { highlight: elbowHl, pickMeta: elbowPick });
    }

    drawArmChain("R", -1, robotState.rightArmAngle, robotState.rightElbowAngle);
    drawArmChain("L",  1, robotState.leftArmAngle,  robotState.leftElbowAngle);

    // --- سلسلة الساق الهرمية: مفصل الفخذ -> الفخذ -> مفصل الركبة -> الساق -> القدم ---
    function drawLegChain(sideChar, signX, hipAngle, kneeAngle) {
      const legId = sideChar === "R" ? "right-leg" : "left-leg";
      const legLabel = sideChar === "R" ? "Right Leg" : "Left Leg";
      const legPick = { id: legId, label: legLabel, group: "leg", side: sideChar };
      const legHl = partHighlight(legId);

      const hipX = signX * (0.22 * sBody);
      let hipPivot = mat4Translate(root, hipX, hipY - 0.04 * sLegs, 0);
      hipPivot = mat4RotateX(hipPivot, hipAngle);

      let mHipJoint = mat4Scale(hipPivot, 0.22 * sLegs, 0.16 * sLegs, 0.24 * sLegs);
      drawMeshBox(mHipJoint, COL_JOINT_WARM, { highlight: legHl, pickMeta: legPick });

      let mThigh = mat4Translate(hipPivot, 0, -thighLen * 0.5 - 0.03 * sLegs, 0);
      mThigh = mat4Scale(mThigh, 0.25 * sLegs, thighLen, 0.27 * sLegs);
      drawMeshBox(mThigh, COL_ARMOR_WHITE, { highlight: legHl, pickMeta: legPick });

      let kneePivot = mat4Translate(hipPivot, 0, -thighLen - 0.05 * sLegs, 0);
      kneePivot = mat4RotateX(kneePivot, kneeAngle);

      let mKnee = mat4Translate(kneePivot, 0, 0, 0.02 * sLegs);
      mKnee = mat4Scale(mKnee, 0.23 * sLegs, 0.13 * sLegs, 0.26 * sLegs);
      drawMeshBox(mKnee, COL_JOINT_METAL, { highlight: legHl, pickMeta: legPick });

      let mShin = mat4Translate(kneePivot, 0, -shinLen * 0.5 - 0.04 * sLegs, 0);
      mShin = mat4Scale(mShin, 0.24 * sLegs, shinLen, 0.26 * sLegs);
      drawMeshBox(mShin, COL_ARMOR_SOFT, { highlight: legHl, pickMeta: legPick });

      const footY = -shinLen - 0.04 * sLegs - footH * 0.5 + 0.02 * sLegs;
      let mFoot = mat4Translate(kneePivot, 0, footY, 0.07 * sLegs);
      mFoot = mat4Scale(mFoot, 0.29 * sLegs, footH, 0.42 * sLegs);
      drawMeshBox(mFoot, COL_ACCENT_BLUE, { highlight: legHl, pickMeta: legPick });
    }

    drawLegChain("R", -1, robotState.rightLegAngle, robotState.rightKneeAngle);
    drawLegChain("L",  1, robotState.leftLegAngle,  robotState.leftKneeAngle);
  }

  const COL_ROBOT_SHADOW = hexRgb("#1E293B");

  /** ترسم ظلًا دائريًا ناعمًا غير مضاء وشفافًا مباشرة أسفل الروبوت. */
  function drawRobotShadow() {
    gl.enable(gl.BLEND);                                // تفعيل مزج الشفافية (Alpha Blending)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); // معادلة الشفافية القياسية
    gl.depthMask(false);                                // عدم كتابة الظل في مخزن العمق حتى لا يقطع الأرضية

    const sWhole = robotState.scale.whole;
    // كلما ارتفع الروبوت أثناء الخطوة (bobY) يصغر الظل قليلًا (بحد أقصى 22%) ليزيد الإحساس بالواقعية
    const shrink = 1.0 - Math.min(0.22, robotState.bobY * 1.1);
    let m = mat4Identity();
    m = mat4Translate(m, robotState.x, robotState.groundY + 0.030, robotState.z); // 0.030م فوق الأرض لمنع تداخل الأسطح (Z-fighting)
    m = mat4RotateY(m, robotState.facingYaw);
    m = mat4Scale(m, 1.90 * sWhole * shrink, 0.002, 1.35 * sWhole * shrink); // قرص بيضاوي مسطح (عرض 1.9م، سمك 0.002م، عمق 1.35م)
    drawMeshBox(m, COL_ROBOT_SHADOW, { alpha: 0.28, unlit: 1.0 }); // شفافية 28% وبدون إضاءة

    gl.depthMask(true);  // إعادة تفعيل الكتابة في مخزن العمق
    gl.disable(gl.BLEND); // إيقاف الشفافية لبقية الأجسام المعتمة
  }

  // =========================================================================
  // 8. ضبط حجم الـ Canvas المتجاوب وأحداث تغيير الشاشة
  // =========================================================================
  let aspect = 16 / 9;

  /** تضبط أبعاد مخزن الرسم في WebGL لتتناسب مع كثافة البكسل (DPR) وتحدّث نسبة العرض للارتفاع. */
  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width || window.innerWidth);
    const h = Math.max(1, rect.height || window.innerHeight);
    const isMobile = Math.min(window.innerWidth, window.innerHeight) < 820;
    const dpr = Math.min(window.devicePixelRatio || 1, isMobile ? 2 : 2);

    const targetW = Math.max(1, Math.floor(w * dpr));
    const targetH = Math.max(1, Math.floor(h * dpr));

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    gl.viewport(0, 0, canvas.width, canvas.height);
    aspect = canvas.width / canvas.height;
  }

  window.addEventListener("resize", resizeCanvas);
  window.addEventListener("orientationchange", () => setTimeout(resizeCanvas, 80));
  document.addEventListener("fullscreenchange", () => {
    document.body.classList.toggle("is-fullscreen", Boolean(document.fullscreenElement));
    setTimeout(resizeCanvas, 50);
  });
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", resizeCanvas);
  }
  resizeCanvas();

  // =========================================================================
  // 9. تتبع الأشعة ثلاثي الأبعاد واختيار أجزاء الروبوت (3D Raycasting & Picking)
  // =========================================================================

  /** تحوّل إحداثيات النقر ثنائية الأبعاد إلى شعاع ثلاثي الأبعاد في الفضاء العالمي { origin, dir }. */
  function rayFromClient(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    // تحويل إحداثيات الماوس بالبكسل إلى إحداثيات شاشة معيارية (NDC) من -1 إلى +1
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = 1 - ((clientY - rect.top) / rect.height) * 2; // عكس Y لأن المتصفح يبدأ من أعلى وWebGL من أسفل

    // عكس مصفوفة الكاميرا × الإسقاط للرجوع من الشاشة 2D إلى العالم 3D
    const invVP = mat4Invert(cameraState.currentViewProj);
    if (!invVP) return null;

    // أخذ نقطتين: واحدة عند أقصى قرب (-1) وأخرى عند أقصى بعد (+1) على نفس خط النظر
    const pNear = transformVec4(invVP, [ndcX, ndcY, -1, 1]);
    const pFar  = transformVec4(invVP, [ndcX, ndcY,  1, 1]);
    if (Math.abs(pNear[3]) < 1e-6 || Math.abs(pFar[3]) < 1e-6) return null;

    // القسمة على W (Perspective Divide) للحصول على الإحداثيات الحقيقية في العالم 3D
    const origin = [pNear[0] / pNear[3], pNear[1] / pNear[3], pNear[2] / pNear[3]];
    const farPt  = [pFar[0] / pFar[3], pFar[1] / pFar[3], pFar[2] / pFar[3]];
    const dir = [farPt[0] - origin[0], farPt[1] - origin[1], farPt[2] - origin[2]];
    const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    return {
      origin,
      dir: [dir[0] / len, dir[1] / len, dir[2] / len], // متجه اتجاه موحد طوله = 1
    };
  }

  /**
   * اختبار تقاطع الشعاع مع صندوق الوحدة المحلي [-0.5, 0.5]^3 بطريقة الـ Slab.
   * تحوّل الشعاع العالمي باستخدام `invModel` لاختبار الصناديق المائلة بسهولة.
   */
  function intersectRayUnitBox(invModel, ray) {
    const o = transformVec4(invModel, [ray.origin[0], ray.origin[1], ray.origin[2], 1]);
    const d = transformVec4(invModel, [ray.dir[0], ray.dir[1], ray.dir[2], 0]);

    let tMin = -Infinity;
    let tMax = Infinity;

    for (let i = 0; i < 3; i++) {
      if (Math.abs(d[i]) < 1e-6) {
        if (o[i] < -0.5 || o[i] > 0.5) return null;
      } else {
        let t1 = (-0.5 - o[i]) / d[i];
        let t2 = ( 0.5 - o[i]) / d[i];
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
        }
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) return null;
      }
    }

    return tMax >= 0 ? Math.max(tMin, 0) : null;
  }

  /** تطلق شعاعًا من موضع المؤشر (clientX, clientY) وتُرجع أقرب جزء من الروبوت أو null. */
  function pickRobotPart(clientX, clientY) {
    const ray = rayFromClient(clientX, clientY);
    if (!ray) return null;

    let closest = null;
    let bestT = Infinity;

    for (const box of pickState.hitBoxes) {
      const t = intersectRayUnitBox(box.invModel, ray);
      if (t !== null && t < bestT) {
        bestT = t;
        closest = box;
      }
    }
    return closest;
  }

  // =========================================================================
  // 10. مراجع عناصر الواجهة (DOM) ودوال مزامنة الحالة
  // =========================================================================
  const uiOverlay = document.getElementById("ui-overlay");
  const selectedPartLabel = document.getElementById("selected-part-label");
  const walkDot = document.getElementById("walk-dot");
  const walkStatusLabel = document.getElementById("walk-status-label");
  const btnWalkToggle = document.getElementById("btn-walk-toggle");
  const btnWalkText = document.getElementById("btn-walk-text");
  const partTooltip = document.getElementById("part-tooltip");
  const scalePanelWrap = document.getElementById("scale-panel-wrap");
  const btnScaleToggle = document.getElementById("btn-scale-toggle");
  const controlDock = document.getElementById("control-dock");
  const btnSheetToggle = document.getElementById("btn-sheet-toggle");
  const shortcutsModal = document.getElementById("shortcuts-modal");

  /** تحدّث نص شارة "Selected:" في الشريط العلوي حسب الجزء المحدد حاليًا. */
  function updateSelectedChip() {
    const match = pickState.hitBoxes.find((b) => b.id === pickState.selectedId);
    selectedPartLabel.textContent = match ? match.label : "None";
  }

  /** تحدّث حالة زر التبديل (L/R) وتنسيق الزر النشط للذراع أو المرفق أو الساق. */
  function setSideToggle(group, side) {
    sideSelection[group] = side;
    const container = document.querySelector(`.side-toggle[data-side-group="${group}"]`);
    if (!container) return;
    container.querySelectorAll(".side-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.side === side);
    });
  }

  function syncWalkUI() {
    const walking = robotState.walking;
    walkDot.classList.toggle("walking", walking);
    walkStatusLabel.textContent = walking ? "Walking" : "Idle";
    btnWalkToggle.classList.toggle("walking", walking);
    btnWalkText.textContent = walking ? "Stop" : "Walk";
    const icon = btnWalkToggle.querySelector(".walk-btn-icon");
    if (icon) icon.textContent = walking ? "■" : "▶";
  }

  /** تحدّد موقع التلميح العائم وتعرض اسم الجزء عند تمرير الماوس عليه. */
  function showTooltip(hit, clientX, clientY) {
    if (!hit || uiOverlay.classList.contains("ui-hidden")) {
      partTooltip.classList.remove("visible");
      return;
    }
    partTooltip.textContent = `${hit.label} • Click to select`;
    const tx = Math.min(window.innerWidth - 180, clientX + 14);
    const ty = Math.max(12, clientY - 34);
    partTooltip.style.transform = `translate(${tx}px, ${ty}px)`;
    partTooltip.classList.add("visible");
  }

  // =========================================================================
  // 11. إدخال الماوس واللمس وعجلة التكبير وتأثير Parallax على الـ Canvas
  // =========================================================================
  const pointers = new Map(); // خريطة المؤشرات النشطة { x, y } لدعم اللمس المتعدد بإصبعين
  let isDragging = false;
  let dragMoved = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let lastDragX = 0;
  let lastDragY = 0;
  let lastPinchDist = 0;

  /** تحسب المسافة الإقليدية بين أول نقطتي لمس للتكبير والتصغير بإصبعين (Pinch Zoom). */
  function getPinchDistance() {
    const pts = Array.from(pointers.values());
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }

  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size === 1) {
      isDragging = true;
      dragMoved = false;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      lastDragX = e.clientX;
      lastDragY = e.clientY;
      cameraState.velYaw = 0;
      cameraState.velPitch = 0;
    } else if (pointers.size === 2) {
      isDragging = false;
      lastPinchDist = getPinchDistance();
    }
  });

  canvas.addEventListener("pointermove", (e) => {

    if (e.pointerType === "mouse" && !isDragging) {
      const rect = canvas.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      const ny = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
      cameraState.targetParallaxYaw = -nx * 0.24;
      cameraState.targetParallaxPitch = -ny * 0.11;
    }

    if (pointers.has(e.pointerId)) {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (pointers.size === 2) {
      const dist = getPinchDistance();
      if (lastPinchDist > 0) {
        const delta = (lastPinchDist - dist) * 0.025;
        cameraState.targetDist = Math.max(4.5, Math.min(15.5, cameraState.targetDist + delta));
      }
      lastPinchDist = dist;
      return;
    }

    if (isDragging && pointers.size === 1) {
      const dx = e.clientX - lastDragX;
      const dy = e.clientY - lastDragY;
      if (Math.hypot(e.clientX - dragStartX, e.clientY - dragStartY) > 5) {
        dragMoved = true;
      }
      const dYaw = -dx * 0.0075;
      const dPitch = dy * 0.006;
      cameraState.targetYaw += dYaw;
      cameraState.targetPitch = Math.max(0.05, Math.min(1.15, cameraState.targetPitch + dPitch));
      cameraState.velYaw = dYaw * 24;
      cameraState.velPitch = dPitch * 24;
      lastDragX = e.clientX;
      lastDragY = e.clientY;
      partTooltip.classList.remove("visible");
      return;
    }

    const hit = pickRobotPart(e.clientX, e.clientY);
    pickState.hoveredId = hit ? hit.id : null;
    canvas.style.cursor = hit ? "pointer" : "grab";
    showTooltip(hit, e.clientX, e.clientY);
  });

  function handlePointerEnd(e) {
    const wasSingleTap = pointers.size === 1 && !dragMoved && isDragging;
    pointers.delete(e.pointerId);

    if (pointers.size < 2) {
      lastPinchDist = 0;
    }
    if (pointers.size === 0) {
      isDragging = false;
    }

    if (wasSingleTap) {
      const hit = pickRobotPart(e.clientX, e.clientY);
      if (hit) {
        pickState.selectedId = hit.id;
        selectedPartLabel.textContent = hit.label;
        if (hit.side && (hit.group === "arm" || hit.group === "elbow" || hit.group === "leg")) {
          setSideToggle(hit.group, hit.side);
        }
      } else {
        pickState.selectedId = null;
        selectedPartLabel.textContent = "None";
      }
    }
  }

  canvas.addEventListener("pointerup", handlePointerEnd);
  canvas.addEventListener("pointercancel", handlePointerEnd);
  canvas.addEventListener("pointerleave", () => {
    pickState.hoveredId = null;
    partTooltip.classList.remove("visible");
    cameraState.targetParallaxYaw = 0;
    cameraState.targetParallaxPitch = 0;
  });

  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      cameraState.targetDist = Math.max(
        4.5,
        Math.min(15.5, cameraState.targetDist + e.deltaY * 0.007)
      );
    },
    { passive: false }
  );

  // =========================================================================
  // 12. الرياضيات، كشف التصادم، والحركة السلسة مع الانزلاق حول العقبات
  // =========================================================================

  /** تحصر القيمة `v` داخل النطاق [min, max]. */
  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  /** تحسب أقصر فرق زاوي بإشارة (في النطاق [-PI, PI]) من `current` إلى `target`. */
  function shortestAngleDiff(current, target) {
    let diff = (target - current + Math.PI) % (Math.PI * 2);
    if (diff < 0) diff += Math.PI * 2;
    return diff - Math.PI;
  }

  /** تخميد أسي سلس نحو الهدف `target` مستقل عن معدل الإطارات (Frame-rate independent). */
  function dampTowards(current, target, speed, dt) {
    return current + (target - current) * (1 - Math.exp(-speed * dt));
  }

  const ROBOT_RADIUS = 0.44; // نصف قطر التصادم الأفقي للروبوت بوحدات العالم
  let lastSlideSign = 1;     // يتذكر آخر اتجاه انزلاق جانبي لمنع تذبذب الروبوت عند الحواف

  /** تُرجع أول عائق يتقاطع مع الدائرة عند (x, z) أو null إذا كان الطريق سالكًا. */
  function findFirstBlockingObstacle(x, z, radius = ROBOT_RADIUS) {
    for (const o of obstacles) {
      const cx = clamp(x, o.minX, o.maxX);
      const cz = clamp(z, o.minZ, o.maxZ);
      const dx = x - cx;
      const dz = z - cz;
      if (dx * dx + dz * dz < radius * radius) {
        return o;
      }
    }
    return null;
  }

  /** تُرجع true إذا كانت الدائرة عند (x, z) تصطدم بأي عائق مسجل. */
  function isCircleBlocked(x, z, radius = ROBOT_RADIUS) {
    return findFirstBlockingObstacle(x, z, radius) !== null;
  }

  /** تدفع الروبوت للخارج تدريجيًا إذا تداخل مع أي عائق (حتى 3 محاولات لتسوية الزوايا). */
  function resolveRobotCollisions(radius = ROBOT_RADIUS) {
    for (let pass = 0; pass < 3; pass++) {
      let pushed = false;
      for (const o of obstacles) {
        const cx = clamp(robotState.x, o.minX, o.maxX);
        const cz = clamp(robotState.z, o.minZ, o.maxZ);
        let dx = robotState.x - cx;
        let dz = robotState.z - cz;
        const distSq = dx * dx + dz * dz;

        if (distSq >= radius * radius) continue;

        pushed = true;
        if (distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          const overlap = radius - dist;
          robotState.x += (dx / dist) * overlap;
          robotState.z += (dz / dist) * overlap;
        } else {

          const dLeft = robotState.x - o.minX;
          const dRight = o.maxX - robotState.x;
          const dTop = robotState.z - o.minZ;
          const dBottom = o.maxZ - robotState.z;
          const minD = Math.min(dLeft, dRight, dTop, dBottom);
          if (minD === dLeft) robotState.x = o.minX - radius;
          else if (minD === dRight) robotState.x = o.maxX + radius;
          else if (minD === dTop) robotState.z = o.minZ - radius;
          else robotState.z = o.maxZ + radius;
        }
      }
      if (!pushed) break;
    }
  }

  /**
   * تحرك الروبوت بمقدار (dx, dz) وتحل التصادمات، وإذا كان الطريق مسدودًا من الأمام
   * تقوم بتمرير الروبوت بسلاسة على المماس الجانبي حول حافة العائق.
   */
  function moveRobotSmoothly(dx, dz) {
    const intendedDist = Math.hypot(dx, dz);
    if (intendedDist < 1e-6) return;

    const startX = robotState.x;
    const startZ = robotState.z;
    const dirX = dx / intendedDist;
    const dirZ = dz / intendedDist;

    robotState.x += dx;
    robotState.z += dz;
    resolveRobotCollisions();

    const movedDist = Math.hypot(robotState.x - startX, robotState.z - startZ);

    if (movedDist < intendedDist * 0.45) {
      const blocker = findFirstBlockingObstacle(
        startX + dirX * (ROBOT_RADIUS + 0.15),
        startZ + dirZ * (ROBOT_RADIUS + 0.15),
        ROBOT_RADIUS
      );

      const tanX = -dirZ;
      const tanZ = dirX;

      let sign = lastSlideSign;
      if (blocker) {
        const obsCenterX = (blocker.minX + blocker.maxX) * 0.5;
        const obsCenterZ = (blocker.minZ + blocker.maxZ) * 0.5;
        const awayDot = (startX - obsCenterX) * tanX + (startZ - obsCenterZ) * tanZ;
        if (Math.abs(awayDot) > 0.04) {
          sign = awayDot >= 0 ? 1 : -1;
        }
      }

      const slideDist = intendedDist * 0.88;
      const trySideClear = (s, checkAhead) => {
        const candX = robotState.x + tanX * s * slideDist;
        const candZ = robotState.z + tanZ * s * slideDist;
        if (isCircleBlocked(candX, candZ, ROBOT_RADIUS * 0.92)) return false;
        if (checkAhead) {
          const aheadX = startX + tanX * s * 0.75;
          const aheadZ = startZ + tanZ * s * 0.75;
          if (isCircleBlocked(aheadX, aheadZ, ROBOT_RADIUS * 0.85)) return false;
        }
        return true;
      };

      let chosenSign = 0;
      if (trySideClear(sign, true)) chosenSign = sign;
      else if (trySideClear(-sign, true)) chosenSign = -sign;
      else if (trySideClear(sign, false)) chosenSign = sign;
      else if (trySideClear(-sign, false)) chosenSign = -sign;

      if (chosenSign !== 0) {
        lastSlideSign = chosenSign;
        robotState.x += tanX * chosenSign * slideDist;
        robotState.z += tanZ * chosenSign * slideDist;
        resolveRobotCollisions();
      }
    }
  }

  /** تُرجع ارتفاع سطح الأرض (الرصيف/العشب/الحديقة) عند الإحداثيات (x, z). */
  function getGroundElevation(x, z) {
    const onMainRoad = z >= -2.05 && z <= 3.15;
    const onCrossStreet = Math.abs(x + 17.5) < 2.35 || Math.abs(x - 17.5) < 2.35;
    if (onMainRoad || onCrossStreet) return 0.0;

    if (z < -2.05 && z >= -5.05 && Math.abs(x) < 80) return 0.12;
    if (z < -5.05 && z >= -12.6 && Math.abs(x) < 80) return 0.06;
    if (z > 3.15 && z <= 5.72 && Math.abs(x) < 80) return 0.10;

    const onCrossSidewalk =
      (Math.abs(x + 17.5) < 3.65 || Math.abs(x - 17.5) < 3.65) &&
      z >= -47 &&
      z <= 48;
    if (onCrossSidewalk) return 0.10;

    if (x >= -14.4 && x <= 15.4 && z > 5.72 && z <= 14.65) return 0.05;
    return 0.0;
  }

  // =========================================================================
  // 13. دورة المشي الإجرائية والتحكم اليدوي في المفاصل
  // =========================================================================

  /** تحسب زوايا الساقين والركبتين والذراعين والمرفقين والجذع والارتداد العمودي باستخدام دوال الجيب وجيب التمام. */
  function applyWalkPose(phase, strideFactor = 1.0) {
    const s = Math.sin(phase); // موجة جيبية متذبذبة بين -1 و +1 لتأرجح الساقين والذراعين
    const c = Math.cos(phase); // موجة مزاحة 90 درجة لثني الركبة في اللحظة المناسبة أثناء رفع القدم
    robotState.rightLegAngle = s * 0.52 * strideFactor;                        // أقصى تأرجح للفخذ ±0.52 راديان (≈ 30°)
    robotState.leftLegAngle = -s * 0.52 * strideFactor;                        // الساق اليسرى عكس اليمنى
    robotState.rightKneeAngle = Math.max(0, -c) * 0.62 * strideFactor;         // الركبة تنثني للخلف فقط (0 إلى 0.62 راديان)
    robotState.leftKneeAngle = Math.max(0, c) * 0.62 * strideFactor;
    robotState.rightArmAngle = -s * 0.42 * strideFactor;                       // الذراع تتأرجح عكس الساق لتوازن المشي (±0.42 راديان)
    robotState.leftArmAngle = s * 0.42 * strideFactor;
    robotState.rightElbowAngle = -0.24 - Math.max(0, -s) * 0.42 * strideFactor;// المرفق ينثني أكثر عند تأرجح الذراع للأمام
    robotState.leftElbowAngle = -0.24 - Math.max(0, s) * 0.42 * strideFactor;
    robotState.bobY = Math.abs(s) * 0.055 * strideFactor;                      // ارتداد رأسي خفيف (5.5 سم) مع كل خطوة
    robotState.torsoTwist = s * 0.08 * strideFactor;                           // التواء خفيف للكتفين (≈ 4.5°)
    robotState.torsoLean = 0.06 * strideFactor;                                // ميل للأمام أثناء المشي (≈ 3.4°)
  }

  /** تنفّذ حركة مستمرة لأحد المفاصل (من أزرار الواجهة أو مفاتيح Q/E) بنسبة الزمن dt. */
  function applyAction(action, dt) {
    const rotSpeed = 1.9 * dt;
    robotState.returningToIdle = false;

    switch (action) {
      case "head-left":
        robotState.headYaw = clamp(robotState.headYaw - rotSpeed, -1.25, 1.25);
        break;
      case "head-right":
        robotState.headYaw = clamp(robotState.headYaw + rotSpeed, -1.25, 1.25);
        break;
      case "arm-up":
        if (sideSelection.arm === "R") {
          robotState.rightArmAngle = clamp(robotState.rightArmAngle - rotSpeed, -2.5, 0.85);
        } else {
          robotState.leftArmAngle = clamp(robotState.leftArmAngle - rotSpeed, -2.5, 0.85);
        }
        break;
      case "arm-down":
        if (sideSelection.arm === "R") {
          robotState.rightArmAngle = clamp(robotState.rightArmAngle + rotSpeed, -2.5, 0.85);
        } else {
          robotState.leftArmAngle = clamp(robotState.leftArmAngle + rotSpeed, -2.5, 0.85);
        }
        break;
      case "elbow-up":
        if (sideSelection.elbow === "R") {
          robotState.rightElbowAngle = clamp(robotState.rightElbowAngle - rotSpeed, -2.1, 0.15);
        } else {
          robotState.leftElbowAngle = clamp(robotState.leftElbowAngle - rotSpeed, -2.1, 0.15);
        }
        break;
      case "elbow-down":
        if (sideSelection.elbow === "R") {
          robotState.rightElbowAngle = clamp(robotState.rightElbowAngle + rotSpeed, -2.1, 0.15);
        } else {
          robotState.leftElbowAngle = clamp(robotState.leftElbowAngle + rotSpeed, -2.1, 0.15);
        }
        break;
      case "leg-forward":
        if (sideSelection.leg === "R") {
          robotState.rightLegAngle = clamp(robotState.rightLegAngle - rotSpeed, -0.95, 0.85);
          robotState.rightKneeAngle = clamp(-robotState.rightLegAngle * 0.55, 0, 0.7);
        } else {
          robotState.leftLegAngle = clamp(robotState.leftLegAngle - rotSpeed, -0.95, 0.85);
          robotState.leftKneeAngle = clamp(-robotState.leftLegAngle * 0.55, 0, 0.7);
        }
        break;
      case "leg-back":
        if (sideSelection.leg === "R") {
          robotState.rightLegAngle = clamp(robotState.rightLegAngle + rotSpeed, -0.95, 0.85);
          robotState.rightKneeAngle = clamp(-robotState.rightLegAngle * 0.55, 0, 0.7);
        } else {
          robotState.leftLegAngle = clamp(robotState.leftLegAngle + rotSpeed, -0.95, 0.85);
          robotState.leftKneeAngle = clamp(-robotState.leftLegAngle * 0.55, 0, 0.7);
        }
        break;
    }
  }

  // ربط أحداث الضغط المستمر والإفلات على جميع أزرار المفاصل (.ctrl-btn)
  document.querySelectorAll(".ctrl-btn[data-action]").forEach((btn) => {
    const action = btn.dataset.action;

    const startHold = (e) => {
      e.preventDefault();
      btn.setPointerCapture(e.pointerId);
      btn.classList.add("is-pressed");
      activeHolds.add(action);
      applyAction(action, 0.055);
    };

    const endHold = () => {
      btn.classList.remove("is-pressed");
      activeHolds.delete(action);
    };

    btn.addEventListener("pointerdown", startHold);
    btn.addEventListener("pointerup", endHold);
    btn.addEventListener("pointercancel", endHold);
    btn.addEventListener("lostpointercapture", endHold);
  });

  /** تميّز أزرار الأسهم المطابقة في الـ D-Pad بصريًا حسب اتجاه الحركة النشط. */
  function syncDpadVisuals(dirInput) {
    document.querySelectorAll(".dpad-btn[data-move]").forEach((btn) => {
      const dir = btn.dataset.move;
      const active = Boolean(dirInput[dir]);
      btn.classList.toggle("is-pressed", active);
    });
  }

  // ربط السحب التناظري والنقر في المنتصف لتشغيل المشي التلقائي على كل من الـ D-Pad العائم والمدمج
  document.querySelectorAll(".dpad").forEach((pad) => {
    let padPointerId = null;
    let startX = 0;
    let startY = 0;
    let startedOnCenter = false;
    let swipedMoved = false;

    const updateSwipeFromEvent = (e) => {
      const rect = pad.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      const dist = Math.hypot(dx, dy);
      const deadZone = rect.width * 0.09;

      if (dist < deadZone) {
        dpadSwipe.x = 0;
        dpadSwipe.y = 0;
        dpadSwipe.active = false;
        return;
      }

      dpadSwipe.x = dx / dist;
      dpadSwipe.y = -dy / dist;
      dpadSwipe.active = true;

      if (robotState.walking) {
        robotState.walking = false;
        syncWalkUI(true);
      }
    };

    pad.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      pad.setPointerCapture(e.pointerId);
      padPointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      swipedMoved = false;

      const rect = pad.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const distFromCenter = Math.hypot(e.clientX - cx, e.clientY - cy);
      startedOnCenter = distFromCenter < rect.width * 0.17;

      if (!startedOnCenter) {
        updateSwipeFromEvent(e);
      }
    });

    pad.addEventListener("pointermove", (e) => {
      if (e.pointerId !== padPointerId) return;
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 10) {
        swipedMoved = true;
      }
      if (!startedOnCenter || swipedMoved) {
        updateSwipeFromEvent(e);
      }
    });

    const endPadSwipe = (e) => {
      if (e.pointerId !== padPointerId) return;
      const wasCenterTap = startedOnCenter && !swipedMoved;
      padPointerId = null;
      startedOnCenter = false;
      swipedMoved = false;
      dpadSwipe.x = 0;
      dpadSwipe.y = 0;
      dpadSwipe.active = false;
      if (wasCenterTap) {
        toggleWalk();
      }
    };

    pad.addEventListener("pointerup", endPadSwipe);
    pad.addEventListener("pointercancel", endPadSwipe);
    pad.addEventListener("lostpointercapture", endPadSwipe);
  });

  // ربط أزرار اختيار الجانب (L / R) في الشريط السفلي
  document.querySelectorAll(".side-toggle").forEach((toggle) => {
    const group = toggle.dataset.sideGroup;
    toggle.querySelectorAll(".side-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        setSideToggle(group, btn.dataset.side);
      });
    });
  });

  // =========================================================================
  // 14. التجول التلقائي عبر نقاط المسار (Auto-Walk)
  // =========================================================================

  // مسار مغلق من نقاط التوجيه عبر الشوارع والأرصفة والحديقة مع فترات توقف اختيارية
  const AUTO_WAYPOINTS = [
    { x:  0.0, z:  0.5, pause: 0.0 },
    { x:  7.4, z:  0.5, pause: 0.0 },
    { x: 17.5, z:  0.5, pause: 0.6 },
    { x: 23.0, z:  0.5, pause: 0.8 },
    { x: 17.5, z: -3.6, pause: 0.0 },
    { x: 12.2, z: -4.2, pause: 1.1 },
    { x:  1.2, z: -4.2, pause: 1.1 },
    { x: -5.4, z: -4.2, pause: 0.9 },
    { x: -9.8, z: -4.5, pause: 1.1 },
    { x: -17.5, z: -2.0, pause: 0.0 },
    { x: -23.0, z:  0.5, pause: 0.8 },
    { x: -17.5, z:  4.5, pause: 0.0 },
    { x: -5.6, z:  4.4, pause: 0.5 },
    { x: -5.6, z:  9.8, pause: 0.7 },
    { x: -1.4, z:  9.8, pause: 1.2 },
    { x:  2.4, z:  9.8, pause: 0.8 },
    { x:  6.2, z:  4.5, pause: 0.8 },
    { x:  2.8, z:  1.0, pause: 0.0 },
  ];

  const autoWalkState = {
    wpIndex: 1,
    pauseTimer: 0,
    stuckTimer: 0,
    steerYaw: null,
    lastCheckX: 0,
    lastCheckZ: 0,
  };

  /** تبدّل حالة المشي التلقائي تشغيلًا/إيقافًا وتصفر مؤقتات التوقف والتعثر. */
  function toggleWalk() {
    robotState.walking = !robotState.walking;
    if (robotState.walking) {
      robotState.returningToIdle = false;
      autoWalkState.pauseTimer = 0;
      autoWalkState.stuckTimer = 0;
      autoWalkState.steerYaw = null;
      autoWalkState.lastCheckX = robotState.x;
      autoWalkState.lastCheckZ = robotState.z;
    } else {
      robotState.returningToIdle = true;
    }
    syncWalkUI();
  }
  btnWalkToggle.addEventListener("click", toggleWalk);

  /** تزامن شارة الحالة العلوية وزر Walk/Stop ونقطة منتصف الـ D-Pad مع حالة المشي. */
  function syncWalkUI(manualMoving = false) {
    const walking = robotState.walking;
    walkDot.classList.toggle("walking", walking || manualMoving);
    walkStatusLabel.textContent = walking ? "Auto Walking" : manualMoving ? "Moving" : "Idle";
    btnWalkToggle.classList.toggle("walking", walking);
    btnWalkText.textContent = walking ? "Stop" : "Walk";
    const icon = btnWalkToggle.querySelector(".walk-btn-icon");
    if (icon) icon.textContent = walking ? "■" : "▶";
    document.querySelectorAll("[data-dpad-center='walk']").forEach((btn) => {
      btn.classList.toggle("walking", walking);
    });
  }

  // =========================================================================
  // 15. إعادة الضبط، منزلقات الحجم، لوحة الموبايل السفلية، ونافذة الاختصارات
  // =========================================================================

  /** تعيد الروبوت إلى نقطة البداية والوضعية والمقياس الافتراضي وتلغي التحديد. */
  function resetRobot() {
    robotState.x = 0;
    robotState.z = 0;
    robotState.groundY = 0;
    robotState.facingYaw = 0;
    robotState.targetFacingYaw = 0;
    robotState.headYaw = 0;
    robotState.torsoTwist = 0;
    robotState.torsoLean = 0;
    robotState.rightArmAngle = 0;
    robotState.leftArmAngle = 0;
    robotState.rightElbowAngle = -0.18;
    robotState.leftElbowAngle = -0.18;
    robotState.rightLegAngle = 0;
    robotState.leftLegAngle = 0;
    robotState.rightKneeAngle = 0;
    robotState.leftKneeAngle = 0;
    robotState.walking = false;
    robotState.returningToIdle = false;
    robotState.walkPhase = 0;
    robotState.bobY = 0;
    autoWalkState.wpIndex = 1;
    autoWalkState.pauseTimer = 0;
    autoWalkState.steerYaw = null;
    lastSlideSign = 1;
    pickState.selectedId = null;
    selectedPartLabel.textContent = "None";
    resetScales();
    syncWalkUI(false);
  }
  document.getElementById("btn-reset-robot").addEventListener("click", resetRobot);

  /** تعيد زوايا الكاميرا ومسافة التقريب والـ Parallax إلى الوضع الافتراضي. */
  function resetCamera() {
    cameraState.targetYaw = 0.24;
    cameraState.targetPitch = 0.19;
    cameraState.targetDist = 8.2;
    cameraState.velYaw = 0;
    cameraState.velPitch = 0;
    cameraState.targetParallaxYaw = 0;
    cameraState.targetParallaxPitch = 0;
  }
  document.getElementById("btn-reset-camera").addEventListener("click", resetCamera);

  // ربط كل منزلق حجم وقيمة العرض الخاصة به بالمفتاح المقابل في robotState.scale
  const scaleBindings = [
    ["whole", "slider-scale-whole", "val-scale-whole"],
    ["head",  "slider-scale-head",  "val-scale-head"],
    ["body",  "slider-scale-body",  "val-scale-body"],
    ["arms",  "slider-scale-arms",  "val-scale-arms"],
    ["legs",  "slider-scale-legs",  "val-scale-legs"],
  ];

  function resetScales() {
    for (const [key, sliderId, outId] of scaleBindings) {
      robotState.scale[key] = 1.0;
      const slider = document.getElementById(sliderId);
      const out = document.getElementById(outId);
      if (slider) slider.value = "1";
      if (out) out.textContent = "1.00x";
    }
  }

  for (const [key, sliderId, outId] of scaleBindings) {
    const slider = document.getElementById(sliderId);
    const out = document.getElementById(outId);
    if (!slider || !out) continue;
    slider.addEventListener("input", () => {
      const val = parseFloat(slider.value);
      robotState.scale[key] = val;
      out.textContent = `${val.toFixed(2)}x`;
    });
  }

  document.getElementById("btn-reset-scale").addEventListener("click", resetScales);

  btnScaleToggle.addEventListener("click", () => {
    const open = scalePanelWrap.classList.toggle("open");
    btnScaleToggle.setAttribute("aria-expanded", String(open));
  });

  // لوحة الموبايل الطولية السفلية: تدعم السحب العمودي للطي/الفتح والنقر للتبديل
  let sheetSwipeStartY = 0;
  let sheetSwiping = false;
  let sheetDidSwipe = false;

  btnSheetToggle.addEventListener("pointerdown", (e) => {
    sheetSwiping = true;
    sheetDidSwipe = false;
    sheetSwipeStartY = e.clientY;
    btnSheetToggle.setPointerCapture(e.pointerId);
  });

  btnSheetToggle.addEventListener("pointermove", (e) => {
    if (!sheetSwiping) return;
    const dy = e.clientY - sheetSwipeStartY;
    if (Math.abs(dy) > 16) {
      sheetDidSwipe = true;
      const shouldCollapse = dy > 0;
      controlDock.classList.toggle("sheet-collapsed", shouldCollapse);
      btnSheetToggle.setAttribute("aria-expanded", String(!shouldCollapse));
    }
  });

  const endSheetSwipe = () => {
    sheetSwiping = false;
  };
  btnSheetToggle.addEventListener("pointerup", endSheetSwipe);
  btnSheetToggle.addEventListener("pointercancel", endSheetSwipe);

  btnSheetToggle.addEventListener("click", () => {
    if (sheetDidSwipe) {
      sheetDidSwipe = false;
      return;
    }
    const collapsed = controlDock.classList.toggle("sheet-collapsed");
    btnSheetToggle.setAttribute("aria-expanded", String(!collapsed));
  });

  // تبويبات الفئات في الموبايل (Move / Head / Arms / Legs)
  document.querySelectorAll(".sheet-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      const target = tab.dataset.tab;
      controlDock.classList.remove("sheet-collapsed");
      btnSheetToggle.setAttribute("aria-expanded", "true");

      document.querySelectorAll(".sheet-tab").forEach((t) => {
        const active = t === tab;
        t.classList.toggle("active", active);
        t.setAttribute("aria-selected", String(active));
      });

      document.querySelectorAll(".ctrl-group[data-tab-panel]").forEach((grp) => {
        grp.classList.toggle("active-tab-panel", grp.dataset.tabPanel === target);
      });
    });
  });

  /** تُظهر أو تُخفي طبقة الواجهة بالكامل (عبر زر H أو أيقونة العين). */
  function toggleUI() {
    const hidden = uiOverlay.classList.toggle("ui-hidden");
    if (hidden) partTooltip.classList.remove("visible");
  }
  document.getElementById("btn-toggle-ui").addEventListener("click", toggleUI);

  /** تدخل أو تخرج من وضع ملء الشاشة (Fullscreen). */
  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }
  document.getElementById("btn-fullscreen").addEventListener("click", toggleFullscreen);

  /** تفتح أو تغلق نافذة اختصارات لوحة المفاتيح والماوس. */
  function setShortcutsModal(open) {
    shortcutsModal.hidden = !open;
  }
  document.getElementById("btn-shortcuts").addEventListener("click", () => setShortcutsModal(true));
  document.getElementById("btn-close-shortcuts").addEventListener("click", () => setShortcutsModal(false));
  shortcutsModal.addEventListener("click", (e) => {
    if (e.target === shortcutsModal) setShortcutsModal(false);
  });

  uiOverlay.addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (btn) btn.blur();
  });

  // =========================================================================
  // 16. التعامل مع مدخلات لوحة المفاتيح (WASD، الأسهم، Q/E، Space، R، H، F، ?)
  // =========================================================================

  // ربط رموز المفاتيح الفيزيائية والحروف الإنجليزية والعربية بالاتجاهات الأربعة للحركة
  const MOVE_KEY_MAP = {
    ArrowUp: "up",
    ArrowDown: "down",
    ArrowLeft: "left",
    ArrowRight: "right",
    KeyW: "up",
    KeyS: "down",
    KeyA: "left",
    KeyD: "right",
    w: "up",
    s: "down",
    a: "left",
    d: "right",
    "ص": "up",
    "س": "down",
    "ش": "left",
    "ي": "right",
  };

  function resolveMoveDir(e) {
    return MOVE_KEY_MAP[e.code] || MOVE_KEY_MAP[(e.key || "").toLowerCase()] || null;
  }

  window.addEventListener("keydown", (e) => {
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;

    const moveDir = resolveMoveDir(e);
    if (moveDir) {
      e.preventDefault();
      activeKeys.add(moveDir);
      if (robotState.walking) {
        robotState.walking = false;
        syncWalkUI(true);
      }
      return;
    }

    const k = (e.key || "").toLowerCase();
    if (k === "h" || e.code === "KeyH") {
      toggleUI();
    } else if (e.code === "Space" || e.key === " ") {
      e.preventDefault();
      toggleWalk();
    } else if (k === "r" || e.code === "KeyR") {
      if (e.shiftKey) resetRobot();
      else resetCamera();
    } else if (k === "f" || e.code === "KeyF") {
      toggleFullscreen();
    } else if (e.key === "?" || (e.shiftKey && k === "/")) {
      setShortcutsModal(shortcutsModal.hidden);
    } else if (e.key === "Escape") {
      setShortcutsModal(false);
    } else {
      activeKeys.add(e.code);
      activeKeys.add(k);
    }
  });

  window.addEventListener("keyup", (e) => {
    const moveDir = resolveMoveDir(e);
    if (moveDir) {
      activeKeys.delete(moveDir);
    }
    activeKeys.delete(e.code);
    activeKeys.delete((e.key || "").toLowerCase());
  });

  window.addEventListener("blur", () => {
    activeKeys.clear();
    activeHolds.clear();
    dpadSwipe.x = 0;
    dpadSwipe.y = 0;
    dpadSwipe.active = false;
  });

  // =========================================================================
  // 17. حلقة المحاكاة والرسم الرئيسية (Main Render Loop)
  // =========================================================================
  let lastTime = performance.now();
  let wasManualMoving = false;

  /** تحدّث الفيزياء والحركة بمقدار `dt` ثم ترسم: السماء -> الشبكة -> البيئة -> الظل -> الروبوت. */
  function renderFrame(now) {
    // تحديد أقصى فرق زمني بـ 50 مللي ثانية لمنع القفزات المفاجئة بعد العودة من تبويب آخر
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    // 1. تطبيق أزرار المفاصل المضغوطة باستمرار وتدوير الرأس بمفتاحي Q و E
    for (const action of activeHolds) {
      applyAction(action, dt);
    }
    if (activeKeys.has("KeyQ") || activeKeys.has("q")) applyAction("head-left", dt);
    if (activeKeys.has("KeyE") || activeKeys.has("e")) applyAction("head-right", dt);

    // 2. حساب الحركة اليدوية النسبية لاتجاه الكاميرا (من الكيبورد أو سحب الـ D-Pad)
    const moveUp = activeKeys.has("up");
    const moveDown = activeKeys.has("down");
    const moveLeft = activeKeys.has("left");
    const moveRight = activeKeys.has("right");

    const keyRight = (moveRight ? 1 : 0) - (moveLeft ? 1 : 0);
    const keyForward = (moveUp ? 1 : 0) - (moveDown ? 1 : 0);

    const screenRight = dpadSwipe.active ? dpadSwipe.x : keyRight;
    const screenForward = dpadSwipe.active ? dpadSwipe.y : keyForward;
    const manualMoving = Math.hypot(screenRight, screenForward) > 0.05;

    const dirInput = {
      up: screenForward > 0.32,
      down: screenForward < -0.32,
      left: screenRight < -0.32,
      right: screenRight > 0.32,
    };
    syncDpadVisuals(dirInput);

    if (manualMoving !== wasManualMoving) {
      wasManualMoving = manualMoving;
      if (!manualMoving && !robotState.walking) {
        robotState.returningToIdle = true;
      }
      if (manualMoving) {
        robotState.returningToIdle = false;
      }
      syncWalkUI(manualMoving);
    }

    let isStriding = false;
    let currentSpeed = 0;

    if (manualMoving) {
      // إسقاط مدخلات الشاشة على متجهي الأمام واليمين للكاميرا في المستوى الأفقي XZ
      const fwdX = -Math.sin(cameraState.yaw);
      const fwdZ = -Math.cos(cameraState.yaw);
      const rightX = Math.cos(cameraState.yaw);
      const rightZ = -Math.sin(cameraState.yaw);

      let moveX = rightX * screenRight + fwdX * screenForward;
      let moveZ = rightZ * screenRight + fwdZ * screenForward;
      const len = Math.hypot(moveX, moveZ) || 1;
      moveX /= len;
      moveZ /= len;

      const moveSpeed = 3.35;
      const prevX = robotState.x;
      const prevZ = robotState.z;
      moveRobotSmoothly(moveX * moveSpeed * dt, moveZ * moveSpeed * dt);
      const netDx = robotState.x - prevX;
      const netDz = robotState.z - prevZ;
      const actualDist = Math.hypot(netDx, netDz);
      if (actualDist > 1e-4) {

        const glideYaw = Math.atan2(netDx, netDz);
        const inputYaw = Math.atan2(moveX, moveZ);
        const glideBlend = actualDist < moveSpeed * dt * 0.7 ? 0.65 : 0.0;
        robotState.targetFacingYaw =
          inputYaw + shortestAngleDiff(inputYaw, glideYaw) * glideBlend;
      } else {
        robotState.targetFacingYaw = Math.atan2(moveX, moveZ);
      }
      currentSpeed = actualDist / Math.max(dt, 1e-4);
      isStriding = true;
    } else if (robotState.walking) {

      // 3. التجول التلقائي بين نقاط المسار مع تفادي العقبات بأشعة مروحية واكتشاف التعثر
      if (autoWalkState.pauseTimer > 0) {
        autoWalkState.pauseTimer -= dt;
        robotState.headYaw = Math.sin(autoWalkState.pauseTimer * 3.4) * 0.42;
        robotState.returningToIdle = true;
      } else {
        const wp = AUTO_WAYPOINTS[autoWalkState.wpIndex];
        const dx = wp.x - robotState.x;
        const dz = wp.z - robotState.z;
        const dist = Math.hypot(dx, dz);

        if (dist < 0.48) {
          autoWalkState.pauseTimer = wp.pause;
          autoWalkState.wpIndex = (autoWalkState.wpIndex + 1) % AUTO_WAYPOINTS.length;
          autoWalkState.stuckTimer = 0;
        } else {
          const goalYaw = Math.atan2(dx, dz);
          let bestYaw = goalYaw;

          const offsets = [0, 0.45, -0.45, 0.9, -0.9, 1.4, -1.4, 2.0, -2.0];
          const nearBlocked = isCircleBlocked(
            robotState.x + Math.sin(goalYaw) * 0.9,
            robotState.z + Math.cos(goalYaw) * 0.9
          );
          const farBlocked = isCircleBlocked(
            robotState.x + Math.sin(goalYaw) * 1.7,
            robotState.z + Math.cos(goalYaw) * 1.7
          );

          if (nearBlocked || farBlocked) {
            for (const offset of offsets) {
              const candYaw = goalYaw + offset;
              const cx = Math.sin(candYaw);
              const cz = Math.cos(candYaw);
              const hitNear = isCircleBlocked(robotState.x + cx * 0.9, robotState.z + cz * 0.9);
              const hitFar = isCircleBlocked(robotState.x + cx * 1.7, robotState.z + cz * 1.7);
              if (!hitNear && !hitFar) {
                bestYaw = candYaw;
                break;
              }
              if (!hitNear && bestYaw === goalYaw) {
                bestYaw = candYaw;
              }
            }
          }

          if (autoWalkState.steerYaw === null) {
            autoWalkState.steerYaw = bestYaw;
          } else {
            autoWalkState.steerYaw +=
              shortestAngleDiff(autoWalkState.steerYaw, bestYaw) * (1 - Math.exp(-9 * dt));
          }

          const dirX = Math.sin(autoWalkState.steerYaw);
          const dirZ = Math.cos(autoWalkState.steerYaw);
          const walkSpeed = 2.45;
          const prevX = robotState.x;
          const prevZ = robotState.z;
          moveRobotSmoothly(dirX * walkSpeed * dt, dirZ * walkSpeed * dt);
          const netDx = robotState.x - prevX;
          const netDz = robotState.z - prevZ;
          const actualDist = Math.hypot(netDx, netDz);
          robotState.targetFacingYaw =
            actualDist > 1e-4 ? Math.atan2(netDx, netDz) : autoWalkState.steerYaw;
          currentSpeed = actualDist / Math.max(dt, 1e-4);
          isStriding = true;
          robotState.returningToIdle = false;
          robotState.headYaw = dampTowards(
            robotState.headYaw,
            Math.sin(robotState.walkPhase * 0.5) * 0.08,
            5,
            dt
          );

          autoWalkState.stuckTimer += dt;
          if (autoWalkState.stuckTimer > 1.2) {
            const movedSince = Math.hypot(
              robotState.x - autoWalkState.lastCheckX,
              robotState.z - autoWalkState.lastCheckZ
            );
            autoWalkState.lastCheckX = robotState.x;
            autoWalkState.lastCheckZ = robotState.z;
            autoWalkState.stuckTimer = 0;
            if (movedSince < 0.3) {
              autoWalkState.wpIndex = (autoWalkState.wpIndex + 1) % AUTO_WAYPOINTS.length;
            }
          }
        }
      }
    }

    // 4. تدوير الروبوت بسلاسة نحو targetFacingYaw وتعديل ارتفاعه groundY حسب الرصيف أو العشب
    const yawDiff = shortestAngleDiff(robotState.facingYaw, robotState.targetFacingYaw);
    robotState.facingYaw += yawDiff * (1 - Math.exp(-11 * dt));

    const targetGroundY = getGroundElevation(robotState.x, robotState.z);
    robotState.groundY = dampTowards(robotState.groundY, targetGroundY, 12, dt);

    // 5. تحديث وضعية الأطراف: إما دورة المشي النشطة أو العودة التدريجية لوضع الوقوف الافتراضي
    if (isStriding) {
      const strideSpeed = Math.max(1.8, currentSpeed) * 2.9;
      robotState.walkPhase += dt * strideSpeed;
      const strideFactor = clamp(currentSpeed / 2.6, 0.45, 1.15);
      applyWalkPose(robotState.walkPhase, strideFactor);
    } else if (robotState.returningToIdle) {
      robotState.rightLegAngle = dampTowards(robotState.rightLegAngle, 0, 10, dt);
      robotState.leftLegAngle = dampTowards(robotState.leftLegAngle, 0, 10, dt);
      robotState.rightKneeAngle = dampTowards(robotState.rightKneeAngle, 0, 10, dt);
      robotState.leftKneeAngle = dampTowards(robotState.leftKneeAngle, 0, 10, dt);
      robotState.rightArmAngle = dampTowards(robotState.rightArmAngle, 0, 10, dt);
      robotState.leftArmAngle = dampTowards(robotState.leftArmAngle, 0, 10, dt);
      robotState.rightElbowAngle = dampTowards(robotState.rightElbowAngle, -0.18, 10, dt);
      robotState.leftElbowAngle = dampTowards(robotState.leftElbowAngle, -0.18, 10, dt);
      robotState.bobY = dampTowards(robotState.bobY, 0, 12, dt);
      robotState.torsoTwist = dampTowards(robotState.torsoTwist, 0, 10, dt);
      robotState.torsoLean = dampTowards(robotState.torsoLean, 0, 10, dt);
      if (!robotState.walking) {
        robotState.headYaw = dampTowards(robotState.headYaw, 0, 6, dt);
      }

      const residual =
        Math.abs(robotState.rightLegAngle) +
        Math.abs(robotState.leftLegAngle) +
        Math.abs(robotState.rightArmAngle) +
        Math.abs(robotState.leftArmAngle) +
        Math.abs(robotState.bobY);
      if (residual < 0.008) {
        robotState.rightLegAngle = 0;
        robotState.leftLegAngle = 0;
        robotState.rightKneeAngle = 0;
        robotState.leftKneeAngle = 0;
        robotState.rightArmAngle = 0;
        robotState.leftArmAngle = 0;
        robotState.rightElbowAngle = -0.18;
        robotState.leftElbowAngle = -0.18;
        robotState.bobY = 0;
        robotState.torsoTwist = 0;
        robotState.torsoLean = 0;
        robotState.returningToIdle = false;
      }
    }

    // 6. تحديث القصور الذاتي للكاميرا والتخميد السلس للدوران والتقريب وتتبع الروبوت
    if (!isDragging && (Math.abs(cameraState.velYaw) > 0.001 || Math.abs(cameraState.velPitch) > 0.001)) {
      cameraState.targetYaw += cameraState.velYaw * dt;
      cameraState.targetPitch = clamp(cameraState.targetPitch + cameraState.velPitch * dt, 0.05, 1.15);
      const inertiaDecay = Math.exp(-dt * 8.5);
      cameraState.velYaw *= inertiaDecay;
      cameraState.velPitch *= inertiaDecay;
    }

    const damp = 1 - Math.exp(-dt * 11);
    cameraState.yaw += (cameraState.targetYaw - cameraState.yaw) * damp;
    cameraState.pitch += (cameraState.targetPitch - cameraState.pitch) * damp;
    cameraState.dist += (cameraState.targetDist - cameraState.dist) * damp;
    cameraState.parallaxYaw += (cameraState.targetParallaxYaw - cameraState.parallaxYaw) * (1 - Math.exp(-dt * 7));
    cameraState.parallaxPitch += (cameraState.targetParallaxPitch - cameraState.parallaxPitch) * (1 - Math.exp(-dt * 7));
    cameraState.followX = dampTowards(cameraState.followX, robotState.x, 6.5, dt);
    cameraState.followZ = dampTowards(cameraState.followZ, robotState.z, 6.5, dt);

    // حساب موضع الكاميرا بالإحداثيات الكروية (Spherical Coordinates) حول نقطة الهدف:
    // dist = نصف القطر، effYaw = الزاوية الأفقية، effPitch = زاوية الارتفاع
    const isPortrait = aspect < 0.85; // شاشة طولية (مثل الموبايل)
    const effectiveDist = cameraState.dist / Math.max(0.72, Math.min(1.0, aspect * 1.15)); // إبعاد الكاميرا قليلًا في الشاشات الضيقة
    const targetY = (isPortrait ? 0.88 : 1.08) + robotState.groundY; // نقطة التركيز عند منتصف جسم الروبوت
    const target = [cameraState.followX, targetY, cameraState.followZ];

    const effYaw = cameraState.yaw + cameraState.parallaxYaw;
    const effPitch = clamp(cameraState.pitch + cameraState.parallaxPitch, 0.04, 1.2); // حصر الارتفاع بين 2.3° و 68.7°

    // تحويل الإحداثيات الكروية (dist, yaw, pitch) إلى إحداثيات ديكارتية (x, y, z)
    const eye = [
      target[0] + effectiveDist * Math.cos(effPitch) * Math.sin(effYaw),
      target[1] + effectiveDist * Math.sin(effPitch),
      target[2] + effectiveDist * Math.cos(effPitch) * Math.cos(effYaw),
    ];

    cameraState.currentEye = eye;

    // بناء مصفوفة الإسقاط (زاوية رؤية 44°، حدود العمق من 0.1م إلى 160م) ومصفوفة الكاميرا
    const proj = mat4Perspective((44 * Math.PI) / 180, aspect, 0.1, 160);
    const view = mat4LookAt(eye, target, [0, 1, 0]);
    const viewProj = mat4Multiply(proj, view);
    cameraState.currentViewProj = viewProj;

    // 7. مراحل الرسم بـ WebGL
    gl.clearColor(FOG_COLOR[0], FOG_COLOR[1], FOG_COLOR[2], 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // المرحلة أ: رسم خلفية السماء (مع تعطيل اختبار العمق حتى يُرسم المشهد ثلاثي الأبعاد فوقها)
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.useProgram(skyProgram);
    gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
    gl.enableVertexAttribArray(skyLoc.aPos);
    gl.vertexAttribPointer(skyLoc.aPos, 2, gl.FLOAT, false, 0, 0);
    gl.uniform1f(skyLoc.uSunOffset, Math.sin(effYaw));
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // المرحلة ب: رسم الشبكة الأرضية اللانهائية المثبتة بمضاعفات 4 متر حول نقطة تتبع الكاميرا
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.useProgram(gridProgram);
    gl.bindBuffer(gl.ARRAY_BUFFER, gridBuf);
    gl.enableVertexAttribArray(gridLoc.aPos);
    gl.vertexAttribPointer(gridLoc.aPos, 3, gl.FLOAT, false, 0, 0);
    gl.uniformMatrix4fv(gridLoc.uViewProj, false, viewProj);
    gl.uniform2f(
      gridLoc.uGridOrigin,
      Math.floor(cameraState.followX / 4) * 4,
      Math.floor(cameraState.followZ / 4) * 4
    );
    gl.uniform3fv(gridLoc.uCamPos, eye);
    gl.uniform3fv(gridLoc.uFogColor, FOG_COLOR);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // المرحلة ج: رسم مجسمات الحيّ السكني، ظل الروبوت الأرضي، ثم الروبوت المفصلي
    gl.useProgram(meshProgram);
    gl.bindBuffer(gl.ARRAY_BUFFER, cubePosBuf);
    gl.enableVertexAttribArray(meshLoc.aPos);
    gl.vertexAttribPointer(meshLoc.aPos, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, cubeNormBuf);
    gl.enableVertexAttribArray(meshLoc.aNormal);
    gl.vertexAttribPointer(meshLoc.aNormal, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, cubeIdxBuf);

    gl.uniformMatrix4fv(meshLoc.uViewProj, false, viewProj);
    gl.uniform3fv(meshLoc.uCamPos, eye);
    gl.uniform3fv(meshLoc.uFogColor, FOG_COLOR);

    for (const box of envBoxes) {
      drawMeshBox(box.model, box.color, { emissive: box.emissive });
    }

    drawRobotShadow();
    drawRobot();

    requestAnimationFrame(renderFrame);
  }

  syncWalkUI(false);
  requestAnimationFrame(renderFrame);
})();
