// دالة فورية (IIFE) لعزل جميع متغيرات ودوال WebGL وحالة المحاكاة عن النطاق العام (Global Scope).
(() => {
  "use strict";

  // =========================================================================
  // 1. تهيئة سياق الرسم WebGL
  // =========================================================================
  // كشف الأجهزة اللوحية والموبايل (شاشات اللمس) لضبط الدقة والظلال والأداء تلقائيًا
  const isTouchDevice =
    (typeof navigator !== "undefined" && (navigator.maxTouchPoints > 0 || /Android|iPad|iPhone|iPod|Tablet|Mobile/i.test(navigator.userAgent || ""))) ||
    (typeof window !== "undefined" && window.matchMedia && window.matchMedia("(pointer: coarse)").matches);

  const canvas = document.getElementById("gl-canvas");
  const gl = canvas.getContext("webgl", {
    antialias: true,
    alpha: false,
    stencil: true,
    powerPreference: "high-performance",
  });

  if (!gl) {
    alert("WebGL is not supported in this browser.");
    return;
  }

  // تفعيل دعم فهارس UINT32 في WebGL 1.0 لعرض مجسمات السيارات عالية التفاصيل
  const uintExt = gl.getExtension("OES_element_index_uint");

  // تفعيل Anisotropic Filtering (إن وُجد) لزيادة وضوح الأسفلت والطرق وعلامات الأرضية من الزوايا المائلة بدون التأثير على الأداء
  const anisoExt =
    gl.getExtension("EXT_texture_filter_anisotropic") ||
    gl.getExtension("WEBKIT_EXT_texture_filter_anisotropic") ||
    gl.getExtension("MOZ_EXT_texture_filter_anisotropic");
  const maxAniso = anisoExt
    ? Math.min(4, gl.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 1)
    : 1;

  // =========================================================================
  // 2. مكتبة رياضيات المصفوفات 4×4 (Column-Major لـ WebGL)
  // =========================================================================
  // شرح مبسّط للمناقشة:
  // - المصفوفة 4×4 هي جدول أرقام (4 صفوف × 4 أعمدة = 16 رقمًا) تُرسل لكرت الشاشة (GPU).
  // - نستخدمها لتطبيق ثلاث تحويلات أساسية على أي مجسم ثلاثي الأبعاد:
  //   1) الإزاحة / التحريك (Translation): تغيير موقع الجسم (x, y, z)
  //   2) الدوران (Rotation): لفّ الجسم حول محور X أو Y أو Z بزاوية بالراديان
  //   3) التكبير والتصغير (Scaling): تغيير أبعاد الجسم (العرض، الارتفاع، العمق)
  // - نستخدم التحويلات الهرمية (Hierarchical Transforms):
  //   السيارة هي الأب (Parent) -> مصفوفتها تحدد مكانها ودورانها في الموقف.
  //   العجلات والهيكل هم الأبناء (Children) -> مصفوفة كل عجلة تُضرب في مصفوفة السيارة،
  //   فإذا تحركت السيارة أو لفّت، تتحرك العجلات تلقائيًا معها، وتدور أيضًا حول محورها!
  // - WebGL يقرأ المصفوفة بترتيب الأعمدة (Column-Major):
  //   العمود 0: [0..3]  | العمود 1: [4..7]
  //   العمود 2: [8..11] | العمود 3 (الإزاحة X, Y, Z): [12, 13, 14, 15]

  /** تنشئ مصفوفة الوحدة (Identity Matrix): بدون أي تحويل. */
  function mat4Identity(out = new Float32Array(16)) {
    out.fill(0);
    out[0] = 1;
    out[5] = 1;
    out[10] = 1;
    out[15] = 1;
    return out;
  }

  /** تُنشئ نسخة مستقلة من مصفوفة 4×4. */
  function mat4Clone(m) {
    return new Float32Array(m);
  }

  /** تضرب مصفوفتين 4×4 (a × b) لدمج أكثر من تحويل في مصفوفة واحدة. */
  function mat4Multiply(a, b, out = new Float32Array(16)) {
    const a00 = a[0],  a01 = a[1],  a02 = a[2],  a03 = a[3];
    const a10 = a[4],  a11 = a[5],  a12 = a[6],  a13 = a[7];
    const a20 = a[8],  a21 = a[9],  a22 = a[10], a23 = a[11];
    const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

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

  /** مصفوفة الإزاحة (Translation): تحريك الجسم بمقدار (x, y, z). */
  function mat4Translate(m, x, y, z) {
    const t = mat4Identity();
    t[12] = x;
    t[13] = y;
    t[14] = z;
    return mat4Multiply(m, t);
  }

  /** مصفوفة التحجيم (Scale): تغيير حجم الجسم على المحاور الثلاثة. */
  function mat4Scale(m, x, y, z) {
    const s = mat4Identity();
    s[0] = x;
    s[5] = y;
    s[10] = z;
    return mat4Multiply(m, s);
  }

  /** دوران حول محور X (مثل دوران عجلات السيارة للأمام والخلف). */
  function mat4RotateX(m, rad) {
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const r = mat4Identity();
    r[5] = c;  r[9] = -s;
    r[6] = s;  r[10] = c;
    return mat4Multiply(m, r);
  }

  /** دوران حول محور Y (مثل اتجاه السيارة يمينًا/يسارًا وتوجيه العجلات الأمامية). */
  function mat4RotateY(m, rad) {
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const r = mat4Identity();
    r[0] = c;   r[8] = s;
    r[2] = -s;  r[10] = c;
    return mat4Multiply(m, r);
  }

  /** دوران حول محور Z (مثل فتح وإغلاق ذراع بوابة الجراج). */
  function mat4RotateZ(m, rad) {
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const r = mat4Identity();
    r[0] = c;  r[4] = -s;
    r[1] = s;  r[5] = c;
    return mat4Multiply(m, r);
  }

  /** مصفوفة إسقاط الظل المسطّح (Planar Shadow Projection Matrix) على المستوى y = planeY باتجاه الشمس. */
  function mat4ShadowPlane(lx, ly, lz, planeY = 0.017) {
    const k = 1.0 / ly;
    const out = new Float32Array(16);
    out[0] = 1;
    out[4] = -lx * k;  out[5] = 0;       out[6] = -lz * k;
    out[10] = 1;
    out[12] = lx * k * planeY;
    out[13] = planeY;
    out[14] = lz * k * planeY;
    out[15] = 1;
    return out;
  }

  /** تنشئ مصفوفة دوران 4×4 من Quaternion [x, y, z, w] (يُستخدم في عقد ملفات GLB). */
  function mat4FromQuat(q) {
    const x = q[0], y = q[1], z = q[2], w = q[3];
    const x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2;
    const yy = y * y2, yz = y * z2, zz = z * z2;
    const wx = w * x2, wy = w * y2, wz = w * z2;
    const out = mat4Identity();
    out[0] = 1 - (yy + zz); out[4] = xy - wz;       out[8]  = xz + wy;
    out[1] = xy + wz;       out[5] = 1 - (xx + zz); out[9]  = yz - wx;
    out[2] = xz - wy;       out[6] = yz + wx;       out[10] = 1 - (xx + yy);
    return out;
  }

  /** مصفوفة الإسقاط المنظوري (Perspective Projection): تجعل الأجسام البعيدة أصغر. */
  function mat4Perspective(fovyRad, aspect, near, far) {
    const f = 1.0 / Math.tan(fovyRad / 2);
    const nf = 1 / (near - far);
    const out = new Float32Array(16);
    out[0] = f / aspect;
    out[5] = f;
    out[10] = (far + near) * nf;
    out[11] = -1;
    out[14] = (2 * far * near) * nf;
    return out;
  }

  /** مصفوفة الكاميرا (LookAt View Matrix): تضع الكاميرا عند eye وتوجّهها نحو target. */
  function mat4LookAt(eye, target, up) {
    let zx = eye[0] - target[0];
    let zy = eye[1] - target[1];
    let zz = eye[2] - target[2];
    let len = Math.hypot(zx, zy, zz) || 1;
    zx /= len; zy /= len; zz /= len;

    let xx = up[1] * zz - up[2] * zy;
    let xy = up[2] * zx - up[0] * zz;
    let xz = up[0] * zy - up[1] * zx;
    len = Math.hypot(xx, xy, xz) || 1;
    xx /= len; xy /= len; xz /= len;

    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;

    const out = new Float32Array(16);
    out[0] = xx; out[4] = xy; out[8]  = xz; out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
    out[1] = yx; out[5] = yy; out[9]  = yz; out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
    out[2] = zx; out[6] = zy; out[10] = zz; out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
    out[3] = 0;  out[7] = 0;  out[11] = 0;  out[15] = 1;
    return out;
  }

  // دوال مساعدة للزوايا والحدود
  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  /** تُرجع أقصر فرق زاوي في النطاق [-PI, +PI] لضمان دوران سلس بلا لفّة عكسية. */
  function shortestAngleDiff(current, target) {
    let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return diff;
  }

  // =========================================================================
  // 3. تجميع وبناء برامج الـ Shaders بلغة GLSL
  // =========================================================================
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

  // برنامج رسم السماء: يمزج بسلاسة بين سماء النهار الزرقاء وسماء الليل الكحلية حسب uNightFactor
  const skyProgram = createProgram(
    `
    attribute vec2 aPos;
    varying vec2 vUv;
    void main() {
      vUv = aPos * 0.5 + 0.5;
      gl_Position = vec4(aPos, 0.999, 1.0);
    }
    `,
    `
    precision mediump float;
    varying vec2 vUv;
    uniform float uSunOffset;
    uniform float uNightFactor;

    void main() {
      float h = clamp(vUv.y, 0.0, 1.0);

      // ألوان سماء النهار
      vec3 dayHorizon = vec3(0.90, 0.96, 1.00);
      vec3 dayMid     = vec3(0.68, 0.85, 0.98);
      vec3 dayZenith  = vec3(0.40, 0.68, 0.95);
      vec3 dayCol = mix(dayHorizon, dayMid, smoothstep(0.0, 0.45, h));
      dayCol = mix(dayCol, dayZenith, smoothstep(0.35, 1.0, h));

      // ألوان سماء الليل
      vec3 nightHorizon = vec3(0.11, 0.16, 0.28);
      vec3 nightMid     = vec3(0.06, 0.09, 0.20);
      vec3 nightZenith  = vec3(0.03, 0.05, 0.12);
      vec3 nightCol = mix(nightHorizon, nightMid, smoothstep(0.0, 0.45, h));
      nightCol = mix(nightCol, nightZenith, smoothstep(0.35, 1.0, h));

      vec3 col = mix(dayCol, nightCol, uNightFactor);

      // وهج الشمس نهارًا ووهج القمر ليلًا
      vec2 orbPos = vec2(0.74 + uSunOffset * 0.12, 0.78);
      float orbDist = length((vUv - orbPos) * vec2(1.45, 1.0));
      vec3 sunGlow  = vec3(1.00, 0.95, 0.80) * exp(-orbDist * 4.5) * 0.28;
      vec3 moonGlow = vec3(0.78, 0.86, 1.00) * (exp(-orbDist * 14.0) * 0.55 + exp(-orbDist * 4.5) * 0.16);
      col += mix(sunGlow, moonGlow, uNightFactor);

      gl_FragColor = vec4(col, 1.0);
    }
    `
  );

  // البرنامج الرئيسي لرسم المجسمات ثلاثية الأبعاد (يدعم الخامات Textures + لمعة طلاء السيارات Clearcoat)
  const meshProgram = createProgram(
    `
    attribute vec3 aPos;
    attribute vec3 aNormal;
    attribute vec2 aUv;
    uniform mat4 uModel;
    uniform mat4 uViewProj;
    varying vec3 vNormal;
    varying vec3 vWorldPos;
    varying vec2 vUv;

    void main() {
      vec4 worldPos = uModel * vec4(aPos, 1.0);
      vWorldPos = worldPos.xyz;
      vUv = aUv;
      // تحويل المتجه العمودي للسطح ليواكب دوران المجسم
      vNormal = normalize(mat3(uModel) * aNormal);
      gl_Position = uViewProj * worldPos;
    }
    `,
    `
    precision mediump float;
    varying vec3 vNormal;
    varying vec3 vWorldPos;
    varying vec2 vUv;

    uniform vec3 uColor;
    uniform vec3 uEmissive;
    uniform vec3 uLightDir;
    uniform float uNightFactor;
    uniform vec3 uCamPos;
    uniform vec3 uFogColor;
    uniform float uAlpha;
    uniform float uAlphaCutoff;
    uniform sampler2D uTex;
    uniform float uUseTex;
    uniform float uGloss;

    void main() {
      vec3 N = normalize(vNormal);
      vec3 L = normalize(uLightDir);
      vec3 V = normalize(uCamPos - vWorldPos);
      vec3 H = normalize(L + V);

      // لون السطح وشفافية الخامة (تُستخدم لتلاشي حواف الظل وقص أوراق الأشجار الواقعية)
      vec4 texSample = uUseTex > 0.5 ? texture2D(uTex, vUv) : vec4(1.0);
      if (uAlphaCutoff > 0.0 && texSample.a < uAlphaCutoff) discard;
      vec3 baseCol = texSample.rgb * uColor;

      // إضاءة محيطية نصف كروية (تختلف بين النهار والليل)
      float hemi = N.y * 0.5 + 0.5;
      vec3 daySkyAmb    = vec3(0.66, 0.74, 0.84);
      vec3 dayGroundAmb = vec3(0.38, 0.40, 0.42);
      vec3 nightSkyAmb    = vec3(0.24, 0.30, 0.44);
      vec3 nightGroundAmb = vec3(0.11, 0.13, 0.20);

      vec3 ambient = mix(
        mix(dayGroundAmb, daySkyAmb, hemi),
        mix(nightGroundAmb, nightSkyAmb, hemi),
        uNightFactor
      );

      // إضاءة منتشرة (Diffuse) + لمعان Blinn-Phong + انعكاس سماء Fresnel لطلاء السيارات اللامع
      float diff = max(dot(N, L), 0.0);
      vec3 lightCol = mix(vec3(0.98, 0.96, 0.92), vec3(0.50, 0.60, 0.84), uNightFactor);
      float shininess = mix(28.0, 72.0, uGloss);
      float specStrength = mix(mix(0.18, 0.24, uNightFactor), 0.58, uGloss);
      float spec = pow(max(dot(N, H), 0.0), shininess) * specStrength * diff;

      // لمعة حواف خفيفة (Fresnel Clearcoat) تُبرز انحناءات هيكل السيارة مثل ألعاب الموبايل
      float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0) * uGloss * mix(0.24, 0.16, uNightFactor);
      vec3 envRimCol = mix(vec3(0.84, 0.92, 1.00), vec3(0.28, 0.42, 0.68), uNightFactor);

      vec3 lit = baseCol * (ambient * 0.76 + lightCol * diff * 0.68) + vec3(spec) + envRimCol * fresnel + uEmissive;

      // ضباب مسافة لدمج حواف البيئة مع الأفق بسلاسة
      float dist = length(vWorldPos.xz - uCamPos.xz);
      float fogFactor = smoothstep(32.0, 96.0, dist);
      vec3 finalCol = mix(lit, uFogColor, fogFactor);

      gl_FragColor = vec4(finalCol, uAlpha * texSample.a);
    }
    `
  );

  // حفظ مواقع الـ Attributes والـ Uniforms للأداء السريع
  const skyLocs = {
    aPos: gl.getAttribLocation(skyProgram, "aPos"),
    uSunOffset: gl.getUniformLocation(skyProgram, "uSunOffset"),
    uNightFactor: gl.getUniformLocation(skyProgram, "uNightFactor"),
  };

  const meshLocs = {
    aPos: gl.getAttribLocation(meshProgram, "aPos"),
    aNormal: gl.getAttribLocation(meshProgram, "aNormal"),
    aUv: gl.getAttribLocation(meshProgram, "aUv"),
    uModel: gl.getUniformLocation(meshProgram, "uModel"),
    uViewProj: gl.getUniformLocation(meshProgram, "uViewProj"),
    uColor: gl.getUniformLocation(meshProgram, "uColor"),
    uEmissive: gl.getUniformLocation(meshProgram, "uEmissive"),
    uLightDir: gl.getUniformLocation(meshProgram, "uLightDir"),
    uNightFactor: gl.getUniformLocation(meshProgram, "uNightFactor"),
    uCamPos: gl.getUniformLocation(meshProgram, "uCamPos"),
    uFogColor: gl.getUniformLocation(meshProgram, "uFogColor"),
    uAlpha: gl.getUniformLocation(meshProgram, "uAlpha"),
    uAlphaCutoff: gl.getUniformLocation(meshProgram, "uAlphaCutoff"),
    uTex: gl.getUniformLocation(meshProgram, "uTex"),
    uUseTex: gl.getUniformLocation(meshProgram, "uUseTex"),
    uGloss: gl.getUniformLocation(meshProgram, "uGloss"),
  };

  // خامة بيضاء 1×1 افتراضية تُربط عند رسم المكعبات العادية التي لا تحتاج صورة
  const whiteTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, whiteTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

  // =========================================================================
  // 4. إنشاء الـ Buffers للمجسمات الأساسية (Cube + Cylinder + Sky Quad)
  // =========================================================================

  /** ينشئ مكعب وحدة مركزه (0,0,0) وأبعاده [-0.5, +0.5] مع المتجهات العمودية (Normals). */
  function createCubeGeometry() {
    const positions = new Float32Array([
      // الأمام (+Z)
      -0.5, -0.5,  0.5,   0.5, -0.5,  0.5,   0.5,  0.5,  0.5,  -0.5,  0.5,  0.5,
      // الخلف (-Z)
       0.5, -0.5, -0.5,  -0.5, -0.5, -0.5,  -0.5,  0.5, -0.5,   0.5,  0.5, -0.5,
      // الأعلى (+Y)
      -0.5,  0.5,  0.5,   0.5,  0.5,  0.5,   0.5,  0.5, -0.5,  -0.5,  0.5, -0.5,
      // الأسفل (-Y)
      -0.5, -0.5, -0.5,   0.5, -0.5, -0.5,   0.5, -0.5,  0.5,  -0.5, -0.5,  0.5,
      // اليمين (+X)
       0.5, -0.5,  0.5,   0.5, -0.5, -0.5,   0.5,  0.5, -0.5,   0.5,  0.5,  0.5,
      // اليسار (-X)
      -0.5, -0.5, -0.5,  -0.5, -0.5,  0.5,  -0.5,  0.5,  0.5,  -0.5,  0.5, -0.5,
    ]);

    const normals = new Float32Array([
      // الأمام
      0, 0, 1,   0, 0, 1,   0, 0, 1,   0, 0, 1,
      // الخلف
      0, 0, -1,  0, 0, -1,  0, 0, -1,  0, 0, -1,
      // الأعلى
      0, 1, 0,   0, 1, 0,   0, 1, 0,   0, 1, 0,
      // الأسفل
      0, -1, 0,  0, -1, 0,  0, -1, 0,  0, -1, 0,
      // اليمين
      1, 0, 0,   1, 0, 0,   1, 0, 0,   1, 0, 0,
      // اليسار
      -1, 0, 0,  -1, 0, 0,  -1, 0, 0,  -1, 0, 0,
    ]);

    const indices = new Uint16Array([
      0, 1, 2,   0, 2, 3,
      4, 5, 6,   4, 6, 7,
      8, 9, 10,  8, 10, 11,
      12, 13, 14, 12, 14, 15,
      16, 17, 18, 16, 18, 19,
      20, 21, 22, 20, 22, 23,
    ]);

    const posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, positions, gl.STATIC_DRAW);

    const normBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, normBuf);
    gl.bufferData(gl.ARRAY_BUFFER, normals, gl.STATIC_DRAW);

    const idxBuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

    const uvBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
    // إحداثيات خامة [0, 1] لكل وجه من أوجه المكعب لعرض صور المباني والأسفلت وعلامة P بوضوح
    const faceUvs = new Float32Array([
      // الأمام (+Z)
      0, 1,  1, 1,  1, 0,  0, 0,
      // الخلف (-Z)
      0, 1,  1, 1,  1, 0,  0, 0,
      // الأعلى (+Y)
      0, 1,  1, 1,  1, 0,  0, 0,
      // الأسفل (-Y)
      0, 1,  1, 1,  1, 0,  0, 0,
      // اليمين (+X)
      0, 1,  1, 1,  1, 0,  0, 0,
      // اليسار (-X)
      0, 1,  1, 1,  1, 0,  0, 0,
    ]);
    gl.bufferData(gl.ARRAY_BUFFER, faceUvs, gl.STATIC_DRAW);

    return { posBuf, normBuf, uvBuf, idxBuf, count: indices.length, idxType: gl.UNSIGNED_SHORT };
  }

  /**
   * ينشئ أسطوانة وحدة ممتدة على محور X (طولها 1 من x=-0.5 إلى x=+0.5 ونصف قطرها 0.5).
   * مناسبة جدًا لرسم عجلات السيارات الدائرية والجنوط، ويمكن تدويرها لرسم أعمدة الإنارة!
   */
  function createCylinderGeometry(segments = 20) {
    const positions = [];
    const normals = [];
    const indices = [];
    const r = 0.5;
    let vIdx = 0;

    // السطح الجانبي المنحني
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      const ny = Math.cos(a);
      const nz = Math.sin(a);
      const py = ny * r;
      const pz = nz * r;

      positions.push(-0.5, py, pz);
      normals.push(0, ny, nz);

      positions.push(0.5, py, pz);
      normals.push(0, ny, nz);
    }

    for (let i = 0; i < segments; i++) {
      const b = i * 2;
      indices.push(b, b + 1, b + 3);
      indices.push(b, b + 3, b + 2);
    }
    vIdx = (segments + 1) * 2;

    // الغطاء الأيمن (+X)
    const rightCenter = vIdx++;
    positions.push(0.5, 0, 0);
    normals.push(1, 0, 0);
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      positions.push(0.5, Math.cos(a) * r, Math.sin(a) * r);
      normals.push(1, 0, 0);
    }
    for (let i = 0; i < segments; i++) {
      indices.push(rightCenter, rightCenter + 1 + i, rightCenter + 2 + i);
    }
    vIdx += segments + 1;

    // الغطاء الأيسر (-X)
    const leftCenter = vIdx++;
    positions.push(-0.5, 0, 0);
    normals.push(-1, 0, 0);
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      positions.push(-0.5, Math.cos(a) * r, Math.sin(a) * r);
      normals.push(-1, 0, 0);
    }
    for (let i = 0; i < segments; i++) {
      indices.push(leftCenter, leftCenter + 2 + i, leftCenter + 1 + i);
    }

    const posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(positions), gl.STATIC_DRAW);

    const normBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, normBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(normals), gl.STATIC_DRAW);

    const idxBuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);

    const uvBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array((positions.length / 3) * 2), gl.STATIC_DRAW);

    return { posBuf, normBuf, uvBuf, idxBuf, count: indices.length, idxType: gl.UNSIGNED_SHORT };
  }

  /**
   * تنشئ مخروطًا مقطوعًا رأسيًا (Frustum) ممتدًا على محور +Y من y=0 حتى y=height.
   * تُستخدم للأقماع المرورية الناعمة، وأعمدة الإنارة الأسطوانية المستدقة، وجذوع الأشجار!
   */
  function createFrustumGeometry(bottomR, topR, height, segments = 20) {
    const positions = [];
    const normals = [];
    const uvs = [];
    const indices = [];

    const slope = (bottomR - topR) / Math.max(height, 1e-4);
    const nLen = Math.hypot(1, slope);
    const nr = 1 / nLen;
    const ny = slope / nLen;

    for (let i = 0; i <= segments; i++) {
      const u = i / segments;
      const a = u * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);

      // حلقة القاعدة (y = 0, v = 1)
      positions.push(ca * bottomR, 0, sa * bottomR);
      normals.push(ca * nr, ny, sa * nr);
      uvs.push(u, 1);

      // حلقة القمة (y = height, v = 0)
      positions.push(ca * topR, height, sa * topR);
      normals.push(ca * nr, ny, sa * nr);
      uvs.push(u, 0);
    }

    for (let i = 0; i < segments; i++) {
      const b = i * 2;
      // التفاف عكس عقارب الساعة للوجه الخارجي
      indices.push(b, b + 1, b + 3);
      indices.push(b, b + 3, b + 2);
    }

    // غطاء علوي بسيط لإغلاق القمة
    const topCenter = (segments + 1) * 2;
    positions.push(0, height, 0);
    normals.push(0, 1, 0);
    uvs.push(0.5, 0);
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      positions.push(Math.cos(a) * topR, height, Math.sin(a) * topR);
      normals.push(0, 1, 0);
      uvs.push(0.5, 0);
    }
    for (let i = 0; i < segments; i++) {
      indices.push(topCenter, topCenter + 2 + i, topCenter + 1 + i);
    }

    const posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(positions), gl.STATIC_DRAW);

    const normBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, normBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(normals), gl.STATIC_DRAW);

    const uvBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(uvs), gl.STATIC_DRAW);

    const idxBuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);

    return { posBuf, normBuf, uvBuf, idxBuf, count: indices.length, idxType: gl.UNSIGNED_SHORT };
  }

  /** تنشئ كرة ناعمة (نصف قطر 0.5) تُستخدم لأغصان الأشجار الطبيعية الواقعية. */
  function createSphereGeometry(latBands = 10, lonBands = 14) {
    const positions = [];
    const normals = [];
    const uvs = [];
    const indices = [];

    for (let lat = 0; lat <= latBands; lat++) {
      const v = lat / latBands;
      const theta = v * Math.PI;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      for (let lon = 0; lon <= lonBands; lon++) {
        const u = lon / lonBands;
        const phi = u * Math.PI * 2;
        const nx = sinT * Math.cos(phi);
        const ny = cosT;
        const nz = sinT * Math.sin(phi);
        positions.push(nx * 0.5, ny * 0.5, nz * 0.5);
        normals.push(nx, ny, nz);
        uvs.push(u, v);
      }
    }

    for (let lat = 0; lat < latBands; lat++) {
      for (let lon = 0; lon < lonBands; lon++) {
        const first = lat * (lonBands + 1) + lon;
        const second = first + lonBands + 1;
        indices.push(first, first + 1, second + 1);
        indices.push(first, second + 1, second);
      }
    }

    const posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(positions), gl.STATIC_DRAW);

    const normBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, normBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(normals), gl.STATIC_DRAW);

    const uvBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(uvs), gl.STATIC_DRAW);

    const idxBuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);

    return { posBuf, normBuf, uvBuf, idxBuf, count: indices.length, idxType: gl.UNSIGNED_SHORT };
  }

  const cubeGeo = createCubeGeometry();
  const cylGeo = createCylinderGeometry(20);
  const coneGeo = createFrustumGeometry(0.18, 0.042, 0.70, 20);
  const taperPoleGeo = createFrustumGeometry(0.5, 0.34, 1.0, 16);
  const sphereGeo = createSphereGeometry(10, 14);

  // مربع يملأ الشاشة بالكامل لرسم تدرج السماء
  const skyBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    gl.STATIC_DRAW
  );

  // دوال مساعدة سريعة لربط ورسم المكعب والأسطوانة ومجسمات GLB
  let activeGeo = null;
  let activeTex = null;

  function bindGeometry(geo) {
    if (activeGeo === geo) return;
    activeGeo = geo;
    gl.bindBuffer(gl.ARRAY_BUFFER, geo.posBuf);
    gl.vertexAttribPointer(meshLocs.aPos, 3, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(meshLocs.aPos);

    gl.bindBuffer(gl.ARRAY_BUFFER, geo.normBuf);
    gl.vertexAttribPointer(meshLocs.aNormal, 3, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(meshLocs.aNormal);

    if (geo.uvBuf) {
      gl.bindBuffer(gl.ARRAY_BUFFER, geo.uvBuf);
      gl.vertexAttribPointer(meshLocs.aUv, 2, gl.FLOAT, false, 0, 0);
      gl.enableVertexAttribArray(meshLocs.aUv);
    }

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, geo.idxBuf);
  }

  const BLACK = [0, 0, 0];
  const WHITE = [1, 1, 1];
  let blendEnabled = false;
  let lastUseTex = -1;
  let lastGloss = -1;
  let lastAlpha = -1;
  let lastAlphaCutoff = -1;
  let camFwdX = 0;
  let camFwdZ = -1;
  const staticCarCache = new Map();

  // فحص سريع لإخفاء العناصر الواقعة خلف الكاميرا أو خارج مدى الرؤية (Frustum + Distance Culling)
  function isPointVisible(px, pz, radius = 6, maxDist = 100) {
    const dx = px - state.cam.eye[0];
    const dz = pz - state.cam.eye[2];
    if (dx * dx + dz * dz > maxDist * maxDist) return false;
    return dx * camFwdX + dz * camFwdZ >= -radius;
  }

  function drawMesh(geo, modelMat, color, emissive = BLACK, alpha = 1.0, opts = null) {
    bindGeometry(geo);
    const needsBlend = alpha < 0.999;
    if (needsBlend !== blendEnabled) {
      blendEnabled = needsBlend;
      if (needsBlend) gl.enable(gl.BLEND);
      else gl.disable(gl.BLEND);
    }
    const useTex = opts && opts.tex ? 1.0 : 0.0;
    const tex = useTex > 0.5 ? opts.tex : whiteTex;
    if (activeTex !== tex) {
      activeTex = tex;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
    }
    if (useTex !== lastUseTex) {
      lastUseTex = useTex;
      gl.uniform1f(meshLocs.uUseTex, useTex);
    }
    const gloss = opts && opts.gloss ? opts.gloss : 0.0;
    if (gloss !== lastGloss) {
      lastGloss = gloss;
      gl.uniform1f(meshLocs.uGloss, gloss);
    }
    if (alpha !== lastAlpha) {
      lastAlpha = alpha;
      gl.uniform1f(meshLocs.uAlpha, alpha);
    }
    const cutoff = opts && opts.alphaCutoff ? opts.alphaCutoff : 0.0;
    if (cutoff !== lastAlphaCutoff) {
      lastAlphaCutoff = cutoff;
      gl.uniform1f(meshLocs.uAlphaCutoff, cutoff);
    }
    gl.uniformMatrix4fv(meshLocs.uModel, false, modelMat);
    gl.uniform3fv(meshLocs.uColor, color);
    gl.uniform3fv(meshLocs.uEmissive, emissive);
    gl.drawElements(gl.TRIANGLES, geo.count, geo.idxType || gl.UNSIGNED_SHORT, 0);
  }

  function drawCube(parentMat, tx, ty, tz, sx, sy, sz, color, emissive = BLACK, alpha = 1.0) {
    let m = mat4Translate(parentMat, tx, ty, tz);
    m = mat4Scale(m, sx, sy, sz);
    drawMesh(cubeGeo, m, color, emissive, alpha);
  }

  function drawCyl(parentMat, color, emissive = BLACK) {
    drawMesh(cylGeo, parentMat, color, emissive, 1.0);
  }

  // =========================================================================
  // 4.4 توليد خامات واقعية إجرائية (Procedural Canvas2D Textures)
  // =========================================================================
  function createCanvasTexture(w, h, drawFn, repeat = false) {
    if (typeof document === "undefined" || !document.createElement) return whiteTex;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    if (!ctx) return whiteTex;
    drawFn(ctx, w, h);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    const isPot = (w & (w - 1)) === 0 && (h & (h - 1)) === 0;
    if (isPot) {
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    } else {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const wrap = isPot && repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    if (anisoExt && maxAniso > 1) {
      gl.texParameterf(gl.TEXTURE_2D, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, maxAniso);
    }
    return tex;
  }

  function createProceduralTextures() {
    // 1) خامة الأسفلت الخرساني مع آثار إطارات خفيفة وحبيبات حجرية
    const asphaltTex = createCanvasTexture(512, 512, (ctx, w, h) => {
      ctx.fillStyle = "#8e887f";
      ctx.fillRect(0, 0, w, h);
      // تدرّج حبيبي خفيف لمحاكاة الخرسانة والأسفلت
      for (let i = 0; i < 6500; i++) {
        const x = (i * 73) % w;
        const y = (i * 197 + Math.floor(i / 8) * 13) % h;
        const v = 112 + ((i * 29) % 48);
        ctx.fillStyle = `rgba(${v},${v - 4},${v - 9},0.22)`;
        ctx.fillRect(x, y, 2, 2);
      }
      // فواصل خرسانية خفيفة
      ctx.strokeStyle = "rgba(70,66,60,0.22)";
      ctx.lineWidth = 2;
      for (let p = 0; p < w; p += 128) {
        ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, h); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(w, p); ctx.stroke();
      }
      // آثار إطارات ناعمة على الأرضية
      ctx.strokeStyle = "rgba(55,52,48,0.16)";
      ctx.lineWidth = 10;
      ctx.beginPath(); ctx.moveTo(210, 0); ctx.lineTo(210, h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(302, 0); ctx.lineTo(302, h); ctx.stroke();
    }, true);

    // 2) خامة علامة الموقف الزرقاء (P) للأرضية واللافتة
    const parkingPTex = createCanvasTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = "#1d4ed8";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 16;
      ctx.strokeRect(14, 14, w - 28, h - 28);
      ctx.fillStyle = "#ffffff";
      ctx.font = "900 172px -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("P", w / 2, h / 2 + 8);
    }, false);

    // 3) خامة واجهة الأبراج الزجاجية والخرسانية في الخلفية
    const buildingTex = createCanvasTexture(256, 512, (ctx, w, h) => {
      ctx.fillStyle = "#8a94a0";
      ctx.fillRect(0, 0, w, h);
      // أعمدة خرسانية رأسية
      ctx.fillStyle = "#a3adb8";
      for (let x = 0; x < w; x += 32) {
        ctx.fillRect(x, 0, 6, h);
      }
      // صفوف نوافذ زجاجية عاكسة
      for (let y = 12; y < h - 12; y += 26) {
        for (let x = 8; x < w - 8; x += 32) {
          const warm = ((x * 7 + y * 13) % 19) === 0;
          const grad = ctx.createLinearGradient(x, y, x + 22, y + 18);
          if (warm) {
            grad.addColorStop(0, "#dbeafe");
            grad.addColorStop(1, "#93c5fd");
          } else {
            grad.addColorStop(0, "#3b5169");
            grad.addColorStop(0.5, "#6b88a8");
            grad.addColorStop(1, "#273749");
          }
          ctx.fillStyle = grad;
          ctx.fillRect(x, y, 22, 17);
        }
        ctx.fillStyle = "#6c7682";
        ctx.fillRect(0, y + 19, w, 4);
      }
    }, false);

    // 4) خامة لافتة المحل الأحمر بجانب المدخل ("STOP SHOP")
    const shopSignTex = createCanvasTexture(512, 128, (ctx, w, h) => {
      ctx.fillStyle = "#dc2626";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#fca5a5";
      ctx.lineWidth = 6;
      ctx.strokeRect(4, 4, w - 8, h - 8);
      ctx.fillStyle = "#ffffff";
      ctx.font = "italic 900 72px -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("Stop Shop", w / 2, h / 2 + 4);
    }, false);

    // 5) خامات لوحات الأرقام المصرية (EGYPT مصر + أرقام + حروف عربية لكل سيارة)
    const createLicensePlateTexture = (letters, digits) => {
      return createCanvasTexture(256, 96, (ctx, w, h) => {
        // خلفية اللوحة البيضاء
        ctx.fillStyle = "#f8fafc";
        ctx.fillRect(0, 0, w, h);
        // الشريط الأزرق العلوي المميز للوحات المصرية
        ctx.fillStyle = "#1d4ed8";
        ctx.fillRect(0, 0, w, 30);
        // إطار خارجي داكن
        ctx.strokeStyle = "#1e293b";
        ctx.lineWidth = 6;
        ctx.strokeRect(3, 3, w - 6, h - 6);
        // فاصل رأسي بين الأرقام والحروف
        ctx.fillStyle = "#1e293b";
        ctx.fillRect(w / 2 - 1.5, 30, 3, h - 30);
        // نص EGYPT مصر أعلى اللوحة
        ctx.fillStyle = "#ffffff";
        ctx.font = "800 18px -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText("EGYPT", 14, 16);
        ctx.textAlign = "right";
        ctx.font = "800 19px 'Segoe UI', Tahoma, Arial, sans-serif";
        ctx.fillText("مصر", w - 14, 16);
        // الأرقام على اليسار
        ctx.fillStyle = "#0f172a";
        ctx.font = "900 32px -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(digits, w * 0.25, 65);
        // الحروف العربية على اليمين
        ctx.font = "900 31px 'Segoe UI', Tahoma, Arial, sans-serif";
        ctx.fillText(letters, w * 0.75, 64);
      }, false);
    };

    const plates = {
      player: createLicensePlateTexture("ع م ر", "2 4 1 5"),
      N1:     createLicensePlateTexture("أ ب ج", "4 8 2 1"),
      N3:     createLicensePlateTexture("س م ر", "7 3 9 5"),
      W1:     createLicensePlateTexture("م ن و", "9 0 5 3"),
      E1:     createLicensePlateTexture("د هـ و", "6 1 8 4"),
    };

    // 6) خامة ظل سيارة واقعي ناعم الحواف (Ambient Occlusion + شكل سيدان انسيابي + ظلال العجلات الأربع)
    const carShadowTex = createCanvasTexture(256, 512, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);

      // دالة لرسم بيضاوي ناعم التلاشي بدون الاعتماد على ctx.filter لضمان عملها في كل المتصفحات
      const drawSoftEllipse = (cx, cy, rx, ry, innerAlpha) => {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(rx, ry);
        const grad = ctx.createRadialGradient(0, 0, 0.08, 0, 0, 1.0);
        grad.addColorStop(0.0,  `rgba(0, 0, 0, ${innerAlpha})`);
        grad.addColorStop(0.55, `rgba(0, 0, 0, ${(innerAlpha * 0.62).toFixed(3)})`);
        grad.addColorStop(0.82, `rgba(0, 0, 0, ${(innerAlpha * 0.18).toFixed(3)})`);
        grad.addColorStop(1.0,  "rgba(0, 0, 0, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, 1.0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      };

      // الهالة الخارجية الناعمة (Penumbra) على شكل السيارة المنحني
      drawSoftEllipse(w * 0.5, h * 0.5, 112, 236, 0.36);
      // قلب الظل أسفل الهيكل مع تضييق خفيف عند الصدامين الأمامي والخلفي
      drawSoftEllipse(w * 0.5, h * 0.5,  80, 192, 0.56);
      drawSoftEllipse(w * 0.5, h * 0.20, 68,  66, 0.34);
      drawSoftEllipse(w * 0.5, h * 0.80, 68,  66, 0.34);
      // ظلال التلامس الداكنة أسفل العجلات الأربع لتثبيت السيارة بصريًا على الأسفلت
      drawSoftEllipse(56,  114, 26, 46, 0.65);
      drawSoftEllipse(200, 114, 26, 46, 0.65);
      drawSoftEllipse(56,  386, 26, 46, 0.65);
      drawSoftEllipse(200, 386, 26, 46, 0.65);
    }, false);

    // 7) خامة القمع المروري العاكس (برتقالي ناري + شريطان أبيضان عاكسان)
    const coneTex = createCanvasTexture(64, 256, (ctx, w, h) => {
      ctx.fillStyle = "#f2380f";
      ctx.fillRect(0, 0, w, h);
      // شريطان عاكسان أبيضان مع ظل خفيف واقعي
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(0, h * 0.22, w, h * 0.16);
      ctx.fillRect(0, h * 0.54, w, h * 0.14);
      ctx.fillStyle = "rgba(0,0,0,0.12)";
      ctx.fillRect(0, h * 0.90, w, h * 0.10);
    }, false);

    // 8) خامة أسفلت الشارع العام الممتد (داكن غني مع حبيبات حجرية واقعية)
    const roadTex = createCanvasTexture(512, 256, (ctx, w, h) => {
      ctx.fillStyle = "#343942";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 4200; i++) {
        const x = (i * 89) % w;
        const y = (i * 151 + Math.floor(i / 6) * 17) % h;
        const v = 42 + ((i * 23) % 36);
        ctx.fillStyle = `rgba(${v},${v + 2},${v + 6},0.28)`;
        ctx.fillRect(x, y, 2, 2);
      }
      ctx.fillStyle = "rgba(20,22,26,0.18)";
      ctx.fillRect(0, h * 0.24, w, 14);
      ctx.fillRect(0, h * 0.72, w, 14);
    }, true);

    return { asphaltTex, parkingPTex, buildingTex, shopSignTex, plates, carShadowTex, coneTex, roadTex };
  }

  const procTex = createProceduralTextures();

  // =========================================================================
  // 4.5 محمّل مجسمات GLB النقي متعدد الخامات (Multi-Material Pure WebGL GLB)
  // =========================================================================
  // يدعم مصفوفات node.matrix، فهارس UINT32، الخامات المتعددة، الشفافية للزجاج،
  // وتلوين طلاء السيارة (Car_Paint_-_All_Colors) + تحريك العجلات الأربع!
  // كتالوج السيارات الخمس (موديلات حديثة وكلاسيكية) تعمل جميعها على file:// والسيرفر المحلي
  const CAR_CATALOG = {
    sedan:    { label: "Sedan",       title: "Modern Sedan",     targetLen: 4.30, yawOffset: Math.PI, embedKey: "realisticSedan", scriptUrl: "models/realistic-sedan.js", glbUrl: "models/realistic-sedan.glb" },
    g63:      { label: "G63 AMG",     title: "G63 AMG SUV",      targetLen: 4.42, yawOffset: Math.PI, embedKey: "g63",            scriptUrl: "models/g63.js",             glbUrl: "models/g63.glb" },
    su7:      { label: "SU7 Max",     title: "SU7 Max Sport",    targetLen: 4.36, yawOffset: Math.PI, embedKey: "su7",            scriptUrl: "models/su7.js",             glbUrl: "models/su7.glb" },
    camaro70: { label: "'70 Camaro",  title: "'70 Camaro Z28",   targetLen: 4.34, yawOffset: Math.PI, embedKey: "camaro70",       scriptUrl: "models/camaro70.js",        glbUrl: "models/camaro70.glb" },
    nsx92:    { label: "'92 NSX-R",   title: "'92 Honda NSX-R",  targetLen: 4.24, yawOffset: Math.PI, embedKey: "nsx92",          scriptUrl: "models/nsx92.js",           glbUrl: "models/nsx92.glb" },
  };

  const CAR_MODEL_URLS = {
    realisticSedan: "models/realistic-sedan.glb",
    g63:            "models/g63.glb",
    su7:            "models/su7.glb",
    camaro70:       "models/camaro70.glb",
    nsx92:          "models/nsx92.glb",
    player:         "models/sedan-sports.glb",
    sedan:          "models/sedan.glb",
    suv:            "models/suv-luxury.glb",
    hatch:          "models/hatchback-sports.glb",
    taxi:           "models/taxi.glb",
  };

  // معامل تحجيم مناسب لكل موديل ليتطابق مع حجم الموقف (3.4×5.4م) وصندوق التصادم
  const CAR_MODEL_SCALES = {
    realisticSedan: 0.86,
    player:         1.54,
    sedan:          1.52,
    suv:            1.44,
    hatch:          1.46,
    taxi:           1.48,
  };

  const loadedCarModels = {};
  const sharedTextures = new Map();

  function getAccessorTypedArray(gltf, binBytes, accIdx) {
    const acc = gltf.accessors[accIdx];
    const bv = gltf.bufferViews[acc.bufferView];
    const compSizes = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
    const typeCounts = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
    const compSize = compSizes[acc.componentType];
    const numComps = typeCounts[acc.type];
    const byteOffset = binBytes.byteOffset + (bv.byteOffset || 0) + (acc.byteOffset || 0);
    const stride = bv.byteStride || 0;
    const total = acc.count * numComps;

    const makeArray = (len) => {
      if (acc.componentType === 5126) return new Float32Array(len);
      if (acc.componentType === 5123) return new Uint16Array(len);
      if (acc.componentType === 5125) return new Uint32Array(len);
      return new Uint8Array(len);
    };

    if (!stride || stride === compSize * numComps) {
      const Ctor = makeArray(0).constructor;
      // حماية من أخطاء المحاذاة في الذاكرة (byteOffset alignment) باستخدام slice عند الحاجة
      if (byteOffset % Ctor.BYTES_PER_ELEMENT !== 0) {
        const copy = binBytes.slice(
          (bv.byteOffset || 0) + (acc.byteOffset || 0),
          (bv.byteOffset || 0) + (acc.byteOffset || 0) + total * compSize
        );
        return new Ctor(copy.buffer);
      }
      return new Ctor(binBytes.buffer, byteOffset, total);
    }

    const dv = new DataView(binBytes.buffer, byteOffset);
    const out = makeArray(total);
    for (let i = 0; i < acc.count; i++) {
      const row = i * stride;
      for (let c = 0; c < numComps; c++) {
        const off = row + c * compSize;
        if (acc.componentType === 5126) out[i * numComps + c] = dv.getFloat32(off, true);
        else if (acc.componentType === 5123) out[i * numComps + c] = dv.getUint16(off, true);
        else if (acc.componentType === 5125) out[i * numComps + c] = dv.getUint32(off, true);
        else out[i * numComps + c] = dv.getUint8(off);
      }
    }
    return out;
  }

  function loadTextureFromSource(srcKey, urlOrBlobUrl, revokeOnLoad = false) {
    if (sharedTextures.has(srcKey)) return sharedTextures.get(srcKey);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    const img = new Image();
    img.onload = () => {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      const isPot = (img.width & (img.width - 1)) === 0 && (img.height & (img.height - 1)) === 0;
      if (isPot && img.width > 0 && img.height > 0) {
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      } else {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      }
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (anisoExt && maxAniso > 1) {
        gl.texParameterf(gl.TEXTURE_2D, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, maxAniso);
      }
      if (revokeOnLoad) URL.revokeObjectURL(urlOrBlobUrl);
    };
    img.src = urlOrBlobUrl;
    sharedTextures.set(srcKey, tex);
    return tex;
  }

  /** تحوّل نص Base64 (المضمّن في ملف JS للعمل على file://) إلى ArrayBuffer ثنائي. */
  function base64ToArrayBuffer(b64) {
    const bin = atob(b64);
    const len = bin.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes.buffer;
  }

  /** تحلل محتوى GLB ثنائي (ArrayBuffer) وتبني الـ Buffers والخامات وشجرة العقد. */
  function parseGLBArrayBuffer(arrayBuf, sourceId) {
    const dv = new DataView(arrayBuf);
    const magic = dv.getUint32(0, true);
    if (magic !== 0x46546c67) throw new Error(`Invalid GLB magic in ${sourceId}`);

    let offset = 12;
    let gltf = null;
    let binBytes = null;
    while (offset < arrayBuf.byteLength) {
      const chunkLen = dv.getUint32(offset, true);
      const chunkType = dv.getUint32(offset + 4, true);
      const chunkStart = offset + 8;
      if (chunkType === 0x4e4f534a) {
        const jsonText = new TextDecoder().decode(new Uint8Array(arrayBuf, chunkStart, chunkLen));
        gltf = JSON.parse(jsonText);
      } else if (chunkType === 0x004e4942) {
        binBytes = new Uint8Array(arrayBuf, chunkStart, chunkLen);
      }
      offset = chunkStart + chunkLen;
    }

    // تحميل جميع الصور المضمّنة أو الخارجية داخل مصفوفة imagesTextures
    const baseDir = sourceId.includes("/") ? sourceId.slice(0, sourceId.lastIndexOf("/") + 1) : "";
    const imageTextures = (gltf.images || []).map((imgDef, idx) => {
      if (typeof imgDef.bufferView === "number") {
        const bv = gltf.bufferViews[imgDef.bufferView];
        const imgBytes = binBytes.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
        const blobUrl = URL.createObjectURL(new Blob([imgBytes], { type: imgDef.mimeType || "image/png" }));
        return loadTextureFromSource(`${sourceId}#img${idx}`, blobUrl, true);
      }
      if (imgDef.uri) {
        const texUrl = baseDir + imgDef.uri;
        return loadTextureFromSource(texUrl, texUrl, false);
      }
      return whiteTex;
    });

    const texToImage = (texIdx) => {
      if (typeof texIdx !== "number" || !gltf.textures || !gltf.textures[texIdx]) return null;
      const srcIdx = gltf.textures[texIdx].source;
      return imageTextures[srcIdx] || whiteTex;
    };

    // قراءة جميع المواد (Materials) بما فيها امتداد KHR_materials_pbrSpecularGlossiness وأوراق الأشجار
    const materials = (gltf.materials || []).map((mat) => {
      const pbr = mat.pbrMetallicRoughness || {};
      const sg = (mat.extensions && mat.extensions.KHR_materials_pbrSpecularGlossiness) || null;
      const bf = pbr.baseColorFactor || (sg && sg.diffuseFactor) || [1, 1, 1, 1];
      const texRef = pbr.baseColorTexture || (sg && sg.diffuseTexture) || null;
      const name = mat.name || "";
      return {
        name,
        baseColor: [bf[0], bf[1], bf[2]],
        alpha: bf[3],
        alphaMode: mat.alphaMode || "OPAQUE",
        tex: texRef ? texToImage(texRef.index) : null,
        isPaint: /car_paint/i.test(name),
        isGlass: /glass_ext|window/i.test(name),
        isRedLight: /glass_-_red/i.test(name),
        isHeadlight: /headlight/i.test(name),
        isTire: /tire|rubber/i.test(name),
        isChrome: /chrome|stainless/i.test(name),
        isFoliage: /leaf|leaves|foliage/i.test(name),
      };
    });

    // إنشاء الـ Buffers لكل Mesh داخل ملف الـ GLB
    const meshes = gltf.meshes.map((mesh) => {
      return mesh.primitives.map((prim) => {
        const pos = getAccessorTypedArray(gltf, binBytes, prim.attributes.POSITION);
        const norm = prim.attributes.NORMAL !== undefined
          ? getAccessorTypedArray(gltf, binBytes, prim.attributes.NORMAL)
          : new Float32Array(pos.length);
        const uv = prim.attributes.TEXCOORD_0 !== undefined
          ? getAccessorTypedArray(gltf, binBytes, prim.attributes.TEXCOORD_0)
          : new Float32Array((pos.length / 3) * 2);
        let idx = getAccessorTypedArray(gltf, binBytes, prim.indices);
        let idxType = gltf.accessors[prim.indices].componentType;

        // تحويل الفهارس من Uint32 إلى Uint16 تلقائيًا إذا كانت أصغر من 65535 أو لم يتوفر OES_element_index_uint
        if (idxType === 5125 && !uintExt) {
          idx = new Uint16Array(idx);
          idxType = gl.UNSIGNED_SHORT;
        }

        const posBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
        gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);

        const normBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, normBuf);
        gl.bufferData(gl.ARRAY_BUFFER, norm, gl.STATIC_DRAW);

        const uvBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
        gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STATIC_DRAW);

        const idxBuf = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);

        return {
          posBuf,
          normBuf,
          uvBuf,
          idxBuf,
          count: idx.length,
          idxType,
          matIdx: typeof prim.material === "number" ? prim.material : -1,
        };
      });
    });

    const sceneRoots = gltf.scenes[gltf.scene || 0].nodes || [];
    const fallbackTex = imageTextures[0] || whiteTex;

    // حساب الصندوق المحيط الدقيق للمجسم (Bounding Box) لتوحيد حجم وارتفاع كل سيارة تلقائيًا
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    const nodeLocalMat = (n) => {
      if (n.matrix) return n.matrix;
      let m = mat4Identity();
      if (n.translation) m = mat4Translate(m, n.translation[0], n.translation[1], n.translation[2]);
      if (n.rotation) m = mat4Multiply(m, mat4FromQuat(n.rotation));
      if (n.scale) m = mat4Scale(m, n.scale[0], n.scale[1], n.scale[2]);
      return m;
    };
    const walkBounds = (idx, pm) => {
      const n = gltf.nodes[idx];
      if (!n) return;
      const m = mat4Multiply(pm, nodeLocalMat(n));
      if (typeof n.mesh === "number") {
        for (const p of gltf.meshes[n.mesh].primitives) {
          const a = gltf.accessors[p.attributes.POSITION];
          if (!a || !a.min || !a.max) continue;
          for (const cx of [a.min[0], a.max[0]]) {
            for (const cy of [a.min[1], a.max[1]]) {
              for (const cz of [a.min[2], a.max[2]]) {
                const wx = m[0] * cx + m[4] * cy + m[8] * cz + m[12];
                const wy = m[1] * cx + m[5] * cy + m[9] * cz + m[13];
                const wz = m[2] * cx + m[6] * cy + m[10] * cz + m[14];
                if (wx < min[0]) min[0] = wx; if (wx > max[0]) max[0] = wx;
                if (wy < min[1]) min[1] = wy; if (wy > max[1]) max[1] = wy;
                if (wz < min[2]) min[2] = wz; if (wz > max[2]) max[2] = wz;
              }
            }
          }
        }
      }
      if (n.children) {
        for (const c of n.children) walkBounds(c, m);
      }
    };
    for (const r of sceneRoots) walkBounds(r, mat4Identity());
    const bounds = {
      min,
      max,
      size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
      center: [(min[0] + max[0]) * 0.5, (min[1] + max[1]) * 0.5, (min[2] + max[2]) * 0.5],
    };

    return { nodes: gltf.nodes, sceneRoots, meshes, materials, texture: fallbackTex, bounds };
  }

  async function loadGLBModel(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    const arrayBuf = await res.arrayBuffer();
    return parseGLBArrayBuffer(arrayBuf, url);
  }

  /** تحقن ملف JS لموديل Base64 بشكل غير متزامن لتعمل جميع السيارات الـ 5 على file:// دون تجميد الصفحة. */
  function loadEmbeddedScriptModel(embedKey, scriptUrl) {
    if (typeof document === "undefined" || !document.createElement) return;
    if (loadedCarModels[embedKey]) return;

    const decodeNow = () => {
      if (!window.__EMBEDDED_GLB__ || !window.__EMBEDDED_GLB__[embedKey]) return;
      try {
        const buf = base64ToArrayBuffer(window.__EMBEDDED_GLB__[embedKey]);
        loadedCarModels[embedKey] = parseGLBArrayBuffer(buf, `embedded:${embedKey}`);
        delete window.__EMBEDDED_GLB__[embedKey];
      } catch (err) {
        console.warn(`Embedded ${embedKey} decode failed:`, err.message);
      }
    };

    if (window.__EMBEDDED_GLB__ && window.__EMBEDDED_GLB__[embedKey]) {
      decodeNow();
      return;
    }

    const s = document.createElement("script");
    s.src = scriptUrl;
    s.async = true;
    s.onload = () => {
      decodeNow();
      s.remove();
    };
    s.onerror = () => s.remove();
    document.head.appendChild(s);
  }

  // تحميل مجسمات السيارات الخمس والشجر الواقعي بشكل غير متزامن (لا يعطّل ظهور المشهد على GitHub Pages أو file://)
  function preloadCarModels() {
    const isFileProtocol = typeof window !== "undefined" && window.location && window.location.protocol === "file:";

    // 1) على file://: تحميل حزم Base64 بشكل غير متزامن (بدون حجب الرسم الأول للمشهد)
    const fileOrder = ["su7", "sedan", "g63", "camaro70", "nsx92"];
    if (isFileProtocol) {
      for (const k of fileOrder) {
        const cfg = CAR_CATALOG[k];
        if (cfg && !loadedCarModels[cfg.embedKey]) loadEmbeddedScriptModel(cfg.embedKey, cfg.scriptUrl);
      }
      if (!loadedCarModels.realisticTree) loadEmbeddedScriptModel("realisticTree", "models/realistic-tree.js");
      return;
    }

    // 2) على السيرفر / GitHub Pages: تحميل ملفات GLB مباشرةً بالأولوية (سيارة اللاعب والشجر أولًا، ثم باقي السيارات)
    if (typeof fetch !== "function") return;
    const priorityAssets = [
      { key: "su7",            url: "models/su7.glb",             fallback: "models/su7.js" },
      { key: "realisticTree",  url: "models/realistic-tree.glb",  fallback: "models/realistic-tree.js" },
      { key: "g63",            url: "models/g63.glb",             fallback: "models/g63.js" },
      { key: "realisticSedan", url: "models/realistic-sedan.glb", fallback: "models/realistic-sedan.js" },
      { key: "camaro70",       url: "models/camaro70.glb",        fallback: "models/camaro70.js" },
      { key: "nsx92",          url: "models/nsx92.glb",           fallback: "models/nsx92.js" },
    ];
    for (const item of priorityAssets) {
      if (loadedCarModels[item.key]) continue;
      loadGLBModel(item.url)
        .then((model) => {
          loadedCarModels[item.key] = model;
        })
        .catch(() => {
          if (item.fallback) loadEmbeddedScriptModel(item.key, item.fallback);
        });
    }
  }

  // =========================================================================
  // 5. تعريف أبعاد الجراج، المواقف الثمانية، والسيارات المركونة مسبقًا
  // =========================================================================
  const LOT = {
    minX: -15.5,
    maxX: 15.5,
    minZ: -13.0,
    maxZ: 13.0,
    gateZ: 11.5,
    gateHalfWidth: 3.4,
    bayWidth: 3.4,
    bayDepth: 5.4,
  };

  // قائمة المواقف الثمانية: 4 سيارات متنوعة (حديثة وكلاسيكية) + 4 مواقف فارغة للركن
  const PARKING_BAYS = [
    // الصف الشمالي (السيارات تواجه -Z داخل الموقف، heading = 0)
    { id: "N1", x: -6.0,  z: -8.6, heading: 0,              occupied: true,  carColor: [0.82, 0.22, 0.16], style: "camaro70" },
    { id: "N2", x: -2.0,  z: -8.6, heading: 0,              occupied: false },
    { id: "N3", x:  2.0,  z: -8.6, heading: 0,              occupied: true,  carColor: [0.16, 0.18, 0.22], style: "g63" },
    { id: "N4", x:  6.0,  z: -8.6, heading: 0,              occupied: false },

    // الصف الغربي (السيارة تواجه -X داخل الموقف، heading = +PI/2)
    { id: "W1", x: -11.4, z: -2.0, heading:  Math.PI / 2,   occupied: true,  carColor: [0.82, 0.14, 0.16], style: "nsx92" },
    { id: "W2", x: -11.4, z:  2.6, heading:  Math.PI / 2,   occupied: false },

    // الصف الشرقي (السيارة تواجه +X داخل الموقف، heading = -PI/2)
    { id: "E1", x:  11.4, z: -2.0, heading: -Math.PI / 2,   occupied: true,  carColor: [0.88, 0.90, 0.94], style: "sedan" },
    { id: "E2", x:  11.4, z:  2.6, heading: -Math.PI / 2,   occupied: false },
  ];

  // خريطة للوصول السريع للموقف باستخدام اسمه
  const BAY_MAP = Object.fromEntries(PARKING_BAYS.map((b) => [b.id, b]));
  const VACANT_BAYS = PARKING_BAYS.filter((b) => !b.occupied);

  // مسارات الركن التلقائي المضمونة بدون أي تصادم مع السيارات أو الجدران
  const AUTOPARK_PATHS = {
    N2: [
      { x: -1.0, z:  3.0 },
      { x: -2.0, z: -1.0 },
      { x: -2.0, z: -5.0 },
      { x: -2.0, z: -8.6 },
    ],
    N4: [
      { x:  2.8, z:  4.2 },
      { x:  5.2, z:  0.8 },
      { x:  6.0, z: -3.4 },
      { x:  6.0, z: -8.6 },
    ],
    W2: [
      { x: -1.4, z:  4.6 },
      { x: -3.8, z:  3.0 },
      { x: -6.4, z:  2.6 },
      { x: -11.4, z: 2.6 },
    ],
    E2: [
      { x:  1.4, z:  4.6 },
      { x:  3.8, z:  3.0 },
      { x:  6.4, z:  2.6 },
      { x:  11.4, z: 2.6 },
    ],
  };

  // العوائق الثابتة (AABB) المستخدمة في فحص التصادم مع السيارة
  const STATIC_OBSTACLES = [
    // الأسوار المحيطة بالجراج
    { name: "North Wall", minX: -16.0, maxX: 16.0, minZ: -13.6, maxZ: -12.6 },
    { name: "West Wall",  minX: -16.0, maxX: -15.0, minZ: -13.5, maxZ: 12.1 },
    { name: "East Wall",  minX:  15.0, maxX:  16.0, minZ: -13.5, maxZ: 12.1 },
    // السور الجنوبي مقسوم لجزأين حول مدخل البوابة [-3.4, +3.4]
    { name: "South-West Wall", minX: -16.0, maxX: -3.4, minZ: 11.1, maxZ: 11.9 },
    { name: "South-East Wall", minX:   3.4, maxX: 16.0, minZ: 11.1, maxZ: 11.9 },
    // كشك الحارس وقاعدة البوابة
    { name: "Guard Booth", minX: -6.6, maxX: -4.2, minZ: 11.2, maxZ: 13.6 },
    { name: "Gate Pedestal", minX: -3.55, maxX: -2.85, minZ: 11.15, maxZ: 11.85 },
  ];

  // إضافة الصناديق المحيطة بالسيارات المركونة مسبقًا + أعمدة مؤشرات LED خلف كل موقف
  for (const bay of PARKING_BAYS) {
    // عمود مؤشر LED خلف كل موقف لمنع اختراق السيارة له
    const poleDist = LOT.bayDepth / 2 + 0.35;
    const px = bay.x - Math.sin(bay.heading) * poleDist;
    const pz = bay.z - Math.cos(bay.heading) * poleDist;
    STATIC_OBSTACLES.push({
      name: `Indicator Pole (${bay.id})`,
      minX: px - 0.18,
      maxX: px + 0.18,
      minZ: pz - 0.18,
      maxZ: pz + 0.18,
    });

    if (!bay.occupied) continue;
    const isHorizontal = Math.abs(Math.sin(bay.heading)) > 0.7;
    const halfX = isHorizontal ? 2.22 : 1.02;
    const halfZ = isHorizontal ? 1.02 : 2.22;
    STATIC_OBSTACLES.push({
      name: `Parked Car (${bay.id})`,
      minX: bay.x - halfX,
      maxX: bay.x + halfX,
      minZ: bay.z - halfZ,
      maxZ: bay.z + halfZ,
    });
  }

  // أعمدة البوابة اليمنى ولافتة (P) وأعمدة الإنارة في الأركان الأربعة
  STATIC_OBSTACLES.push(
    { name: "Gate Right Post", minX: 2.96, maxX: 3.44, minZ: 11.26, maxZ: 11.74 },
    { name: "Parking Sign Pole", minX: 4.12, maxX: 4.48, minZ: 11.92, maxZ: 12.28 },
    { name: "Lamp Post (NW)", minX: -14.84, maxX: -14.36, minZ: -12.24, maxZ: -11.76 },
    { name: "Lamp Post (NE)", minX:  14.36, maxX:  14.84, minZ: -12.24, maxZ: -11.76 },
    { name: "Lamp Post (SW)", minX: -14.84, maxX: -14.36, minZ:  10.16, maxZ:  10.64 },
    { name: "Lamp Post (SE)", minX:  14.36, maxX:  14.84, minZ:  10.16, maxZ:  10.64 }
  );

  // عائق ذراع البوابة (يُفعّل فقط عندما تكون الزاوية أقل من 0.85 راديان)
  const GATE_OBSTACLE = {
    name: "Barrier Gate",
    isGate: true,
    minX: -3.2,
    maxX:  3.2,
    minZ: 11.3,
    maxZ: 11.7,
  };

  // حدود خارجية شاملة للجراج + طريق الدخول العريض + الشارع الرئيسي الممتد (400م طول × 22م عرض)
  const ROAD_BOUNDS = {
    minX: -15.0,
    maxX: 15.0,
    minZ: -12.6,
    maxZ: 43.4,
    avenueMinX: -194.0,
    avenueMaxX: 194.0,
    avenueStartZ: 21.6,
    approachHalfWidth: 5.0,
  };

  // مواقع الأشجار المحيطة بالموقف وعلى جانبي الشارع الرئيسي الممتد (400م)
  const TREES = [
    [-19.0, -14.5, 1.15],
    [-19.5,  -4.0, 1.00],
    [-19.2,   7.5, 1.20],
    [-13.0,  16.5, 1.05],
    [ -8.6,  17.5, 0.95],
    [  8.8,  17.2, 1.10],
    [ 13.5,  16.2, 1.00],
    [ 19.2,   7.0, 1.20],
    [ 19.5,  -4.5, 1.00],
    [ 19.0, -14.8, 1.12],
    [ -9.0, -17.0, 1.05],
    [  0.0, -17.6, 1.25],
    [  9.2, -16.8, 1.00],
    // أشجار صف الشارع الرئيسي (شمال وجنوب الطريق الواسع الممتد حتى ±178م)
    [-178, 20.0, 1.15], [-148, 20.0, 1.08], [-118, 20.0, 1.16], [-92, 20.0, 1.10],
    [-68, 20.0, 1.12], [-50, 20.0, 1.15], [-34, 20.0, 1.05], [-20, 20.0, 1.12],
    [20, 20.0, 1.10], [34, 20.0, 1.18], [50, 20.0, 1.05], [68, 20.0, 1.12],
    [92, 20.0, 1.10], [118, 20.0, 1.16], [148, 20.0, 1.08], [178, 20.0, 1.15],
    [-178, 46.8, 1.16], [-148, 46.8, 1.10], [-118, 46.8, 1.18], [-92, 46.8, 1.12],
    [-70, 46.8, 1.18], [-52, 46.8, 1.20], [-36, 46.8, 1.08], [-18, 46.8, 1.15], [0, 46.8, 1.12],
    [18, 46.8, 1.18], [36, 46.8, 1.05], [52, 46.8, 1.20], [70, 46.8, 1.15],
    [92, 46.8, 1.12], [118, 46.8, 1.18], [148, 46.8, 1.10], [178, 46.8, 1.16],
  ];

  // مبانٍ منخفضة التفاصيل في الخلفية لمنح المشهد عمقًا ثلاثي الأبعاد
  const BUILDINGS = [
    { x: -27, z: -20, w: 9,  h: 13, d: 8, col: [0.80, 0.84, 0.90] },
    { x: -14, z: -26, w: 12, h: 17, d: 8, col: [0.74, 0.80, 0.88] },
    { x:   2, z: -28, w: 11, h: 20, d: 9, col: [0.82, 0.85, 0.90] },
    { x:  16, z: -26, w: 10, h: 14, d: 8, col: [0.76, 0.81, 0.88] },
    { x:  28, z: -18, w: 9,  h: 11, d: 8, col: [0.83, 0.86, 0.90] },
    { x: -28, z:   2, w: 8,  h: 10, d: 10, col: [0.79, 0.83, 0.88] },
    { x:  28, z:   2, w: 8,  h: 12, d: 10, col: [0.77, 0.82, 0.88] },
  ];

  // =========================================================================
  // 6. حالة المحاكاة (State)
  // =========================================================================
  const CAR_SPECS = {
    halfWidth: 0.96,
    halfLength: 2.16,
    wheelbase: 2.64,
    wheelRadius: 0.36,
    wheelWidth: 0.28,
    maxSpeed: 16.5,
    maxReverse: -4.8,
    maxSteer: 0.66,
  };

  // نسب السرعات الخمس وتسارع كل نقلة (ناقل حركة أوتوماتيكي ناعم وواقعي: D1 → D5)
  const GEAR_MAX_SPEEDS = [0, 4.0, 7.4, 10.8, 13.8, 17.0];
  const GEAR_ACCEL      = [0, 3.6, 3.0,  2.5,  2.0,  1.6];

  const state = {
    // حالة سيارة اللاعب (تبدأ متوقفة والمحرك مطفأ OFF حتى يقوم اللاعب بتشغيلها)
    engineOn: false,
    car: {
      x: 0.0,
      z: 15.8,
      yaw: 0.0,
      speed: 0.0,
      steerAngle: 0.0,
      wheelSpin: 0.0,
      braking: false,
      reversing: false,
      pitch: 0.0,
      roll: 0.0,
      gearNum: 1,
      rpm: 0,
      shiftCutTimer: 0.0,
      shiftCooldown: 0.0,
      engineStarterTimer: 0.0,
    },

    // قيم مصفوفة التحجيم (Scaling Matrix) للسيارة وأجزائها
    scale: {
      whole: 1.0,
      body: 1.0,
      wheels: 1.0,
    },

    // حالة البوابة، المصابيح، والوضع الليلي
    gateOpen: false,
    gateAngle: 0.0, // 0 = أفقية مغلقة، +1.48 راديان (~85°) = مرفوعة مفتوحة
    gateOpenedFromSide: null, // الجهة التي فُتحت منها البوابة ("inside" أو "outside" أو "crossing")
    lightsOn: true,
    nightMode: false,
    nightFactor: 0.0, // يتدرج بسلاسة بين 0 (نهار) و 1 (ليل)

    // الموقف المستهدف وموديل سيارة اللاعب (SU7 Max بلون Lava Orange) والركن التلقائي
    playerCarModel: "su7",
    targetBayId: "N2",
    parkedBayId: null,
    autoPark: {
      active: false,
      bayId: null,
      waypoints: [],
      wpIndex: 0,
      shifting: false,
      recovery: { active: false, dir: -1, steer: 0, timer: 0, moved: 0, attempts: 0 },
    },

    // حالة التصادم والرسائل
    collisionTimer: 0.0,
    collisionText: "",
    lastGateWarnTime: 0.0,
    wasParked: false,

    // نظام الكاميرا (3 أوضاع: orbit / chase / top + 3 أطوار زوم والافتراضي هو المتوسط 1)
    cam: {
      mode: "chase",
      zoomLevel: 1, // 0: Close (قريب) | 1: Medium (متوسط - افتراضي) | 2: Far (بعيد)
      yaw: 0.42,
      pitch: 0.48,
      distance: 19.5,
      targetYaw: 0.42,
      targetPitch: 0.48,
      targetDistance: 19.5,
      eye: [0, 3.2, 23.2],
      target: [0, 1.0, 12.8],
    },

    // الغيار النشط لدواسة البنزين (D للأمام / R للخلف)
    driveGear: "D",

    // حالة مفاتيح القيادة والدركسيون والدواسات
    input: {
      forward: false,
      backward: false,
      left: false,
      right: false,
      brake: false,
      gas: false,
      wheelSteer: null,
    },

    elapsed: 0.0,
  };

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
  // 9.5 محرك الصوت الواقعي (تسجيل المستخدم الحقيقي بدون أي دمج أو تداخل بين صوتين)
  // =========================================================================
  const soundEngine = (() => {
    const AudioCtx = typeof window !== "undefined" ? (window.AudioContext || window.webkitAudioContext) : null;
    let ctx = null;
    let masterGain = null;
    let engineFilter = null;
    let engineMasterGain = null;
    let skidGain = null;
    let engineIdleSrc = null;
    let tireSkidSrc = null;
    let buffers = {};
    let decoded = false;
    let decoding = false;
    let muted = false;
    let initialized = false;
    let lastCollisionAt = 0;
    let lastBrakeScreechAt = 0;
    let ignitionHoldUntil = 0;
    let pendingStart = false;

    function startLoops() {
      if (!ctx || !decoded) return;
      if (buffers.engineIdle && !engineIdleSrc) {
        engineIdleSrc = ctx.createBufferSource();
        engineIdleSrc.buffer = buffers.engineIdle;
        engineIdleSrc.loop = true;
        engineIdleSrc.playbackRate.value = 0.95;
        engineIdleSrc.connect(engineFilter);
        engineIdleSrc.start();
      }
      if (buffers.tireSkid && !tireSkidSrc) {
        tireSkidSrc = ctx.createBufferSource();
        tireSkidSrc.buffer = buffers.tireSkid;
        tireSkidSrc.loop = true;
        tireSkidSrc.playbackRate.value = 0.95;
        tireSkidSrc.connect(skidGain);
        tireSkidSrc.start();
      }
    }

    function decodeEmbeddedAudio() {
      if (!ctx || decoding || decoded) return;
      const bundle = typeof window !== "undefined" ? window.__EMBEDDED_AUDIO__ : null;
      if (!bundle) return;
      decoding = true;
      const keys = Object.keys(bundle);
      Promise.all(
        keys.map(async (k) => {
          try {
            const buf = base64ToArrayBuffer(bundle[k]);
            buffers[k] = await ctx.decodeAudioData(buf);
          } catch (err) {
            console.warn(`Audio decode failed for ${k}:`, err);
          }
        })
      ).then(() => {
        decoded = true;
        decoding = false;
        startLoops();
        if (pendingStart && state.engineOn && !muted) {
          pendingStart = false;
          ignitionHoldUntil = ctx.currentTime + 2.35;
          playOneShot(buffers.ignition, 0.85, 1.0);
        }
      });
    }

    function unlock() {
      if (!AudioCtx) return;
      if (!initialized) {
        try {
          ctx = new AudioCtx();
          masterGain = ctx.createGain();
          masterGain.gain.value = muted ? 0 : 0.65;
          masterGain.connect(ctx.destination);

          // قناة واحدة نظيفة لصوت موتور السيارة المسجّل (بدون خلط صوتين)
          engineFilter = ctx.createBiquadFilter();
          engineFilter.type = "lowpass";
          engineFilter.frequency.value = 1400;
          engineFilter.Q.value = 0.7;

          engineMasterGain = ctx.createGain();
          engineMasterGain.gain.value = 0.0;
          engineFilter.connect(engineMasterGain);
          engineMasterGain.connect(masterGain);

          // قناة صوت احتكاك الكوتش بالأسفلت عند الفرملة
          skidGain = ctx.createGain();
          skidGain.gain.value = 0.0;
          skidGain.connect(masterGain);

          initialized = true;
          decodeEmbeddedAudio();
        } catch (err) {
          console.warn("Web Audio init failed:", err);
        }
      }
      if (ctx && ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
    }

    function setMuted(nextMuted) {
      muted = Boolean(nextMuted);
      if (ui.btnSound) ui.btnSound.classList.toggle("is-muted", muted);
      if (ctx && masterGain) {
        masterGain.gain.setTargetAtTime(muted ? 0 : 0.65, ctx.currentTime, 0.04);
      }
    }

    function toggleMute() {
      unlock();
      setMuted(!muted);
      showToast(muted ? "Sound: Muted" : "Sound: ON", "info", 1100);
    }

    function playOneShot(buffer, vol = 0.5, rate = 1.0) {
      if (!initialized || !ctx || !buffer || muted || ctx.state !== "running") return;
      const src = ctx.createBufferSource();
      const g = ctx.createGain();
      src.buffer = buffer;
      src.playbackRate.value = rate;
      g.gain.value = vol;
      src.connect(g);
      g.connect(masterGain);
      src.start();
    }

    function update(car, throttle, dt, engineOn) {
      if (!initialized || !ctx || ctx.state !== "running" || !decoded) return;
      const now = ctx.currentTime;
      const absSpeed = Math.abs(car.speed);
      const speedNorm = clamp(absSpeed / CAR_SPECS.maxSpeed, 0, 1);

      if (!engineOn) {
        engineMasterGain.gain.setTargetAtTime(0.0, now, 0.05);
        skidGain.gain.setTargetAtTime(0.0, now, 0.05);
        return;
      }

      // انتظار انتهاء صوت التدوير (Ignition) قبل دخول صوت الدوران المستمر بدون تداخل
      if (now < ignitionHoldUntil) {
        engineMasterGain.gain.setTargetAtTime(0.0, now, 0.06);
        return;
      }

      const rpmNorm = clamp((car.rpm - 850) / 6000, 0, 1);
      const isAccel = Math.abs(throttle) > 0.05;
      const inShift = car.shiftCutTimer > 0;
      const shiftDip = inShift ? 0.55 : 1.0;
      const rateSmooth = inShift ? 0.14 : 0.08;

      // تعديل سرعة وتصفية صوت الموتور الواحد بسلاسة حسب الـ RPM والنقلة الحالية
      if (engineIdleSrc) {
        engineIdleSrc.playbackRate.setTargetAtTime(0.95 + rpmNorm * 0.90, now, rateSmooth);
      }
      engineFilter.frequency.setTargetAtTime(1200 + rpmNorm * 4000, now, 0.08);
      engineMasterGain.gain.setTargetAtTime((0.55 + rpmNorm * 0.30 + (isAccel ? 0.08 : 0)) * shiftDip, now, 0.07);

      // صوت احتكاك الكوتش بالأسفلت الحقيقي عند الفرملة القوية
      const brakingHard = car.braking && absSpeed > 1.2;
      if (brakingHard) {
        const skidVol = clamp((absSpeed - 1.0) / 8.5, 0.12, 0.48);
        skidGain.gain.setTargetAtTime(skidVol, now, 0.04);
        if (tireSkidSrc) {
          tireSkidSrc.playbackRate.setTargetAtTime(0.88 + speedNorm * 0.30, now, 0.05);
        }
        const nowMs = performance.now();
        if (absSpeed > 3.2 && nowMs - lastBrakeScreechAt > 900) {
          lastBrakeScreechAt = nowMs;
          playOneShot(buffers.brakeScreech, clamp(absSpeed / 11.0, 0.28, 0.58), 0.96 + Math.random() * 0.08);
        }
      } else {
        skidGain.gain.setTargetAtTime(0.0, now, 0.06);
      }
    }

    function playEngineStart() {
      unlock();
      if (!initialized || !ctx) return;
      if (!decoded || !buffers.ignition) {
        pendingStart = true;
        return;
      }
      ignitionHoldUntil = ctx.currentTime + 2.35;
      if (engineMasterGain) engineMasterGain.gain.setTargetAtTime(0.0, ctx.currentTime, 0.04);
      playOneShot(buffers.ignition, 0.85, 1.0);
    }

    function playEngineStop() {
      pendingStart = false;
      ignitionHoldUntil = 0;
      if (!initialized || !ctx || ctx.state !== "running") return;
      if (engineMasterGain) engineMasterGain.gain.setTargetAtTime(0.0, ctx.currentTime, 0.05);
      playOneShot(buffers.engineStop, 0.85, 1.0);
    }

    function playShiftPop() {
      // النقلة تتم بسلاسة عبر خفض صوت الموتور والـ RPM مؤقتًا بدون أي نغمة اصطناعية مزعجة
      if (!initialized || !ctx || muted || ctx.state !== "running" || !engineFilter) return;
      const now = ctx.currentTime;
      engineFilter.frequency.setTargetAtTime(420, now, 0.06);
    }

    function playCollision(intensity = 1.0) {
      if (!initialized || !ctx || muted || ctx.state !== "running") return;
      const nowMs = performance.now();
      if (nowMs - lastCollisionAt < 280) return;
      lastCollisionAt = nowMs;
      playOneShot(buffers.crash, clamp(intensity * 0.72, 0.30, 0.85), 0.94 + Math.random() * 0.12);
    }

    function playGearClick() {
      if (!initialized || !ctx || muted || ctx.state !== "running") return;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(800, t);
      osc.frequency.exponentialRampToValueAtTime(300, t + 0.04);
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
      osc.connect(g);
      g.connect(masterGain);
      osc.start(t);
      osc.stop(t + 0.06);
    }

    function playGateSound(opening) {
      if (!initialized || !ctx || muted || ctx.state !== "running") return;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(opening ? 440 : 560, t);
      osc.frequency.exponentialRampToValueAtTime(opening ? 620 : 380, t + 0.18);
      g.gain.setValueAtTime(0.11, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(g);
      g.connect(masterGain);
      osc.start(t);
      osc.stop(t + 0.25);
    }

    function playParkSuccess() {
      if (!initialized || !ctx || muted || ctx.state !== "running") return;
      const t = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, t + i * 0.09);
        g.gain.setValueAtTime(0.14, t + i * 0.09);
        g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.09 + 0.35);
        osc.connect(g);
        g.connect(masterGain);
        osc.start(t + i * 0.09);
        osc.stop(t + i * 0.09 + 0.38);
      });
    }

    return {
      unlock,
      setMuted,
      toggleMute,
      update,
      playEngineStart,
      playEngineStop,
      playShiftPop,
      playCollision,
      playGearClick,
      playGateSound,
      playParkSuccess,
    };
  })();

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
})();
