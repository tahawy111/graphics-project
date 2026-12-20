// دالة فورية (IIFE) لعزل جميع متغيرات ودوال WebGL وحالة المحاكاة عن النطاق العام (Global Scope).
(() => {
  "use strict";

  // =========================================================================
  // 1. تهيئة سياق الرسم WebGL
  // =========================================================================
  const canvas = document.getElementById("gl-canvas");
  const gl = canvas.getContext("webgl", {
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
  });

  if (!gl) {
    alert("WebGL is not supported in this browser.");
    return;
  }

  // تفعيل دعم فهارس UINT32 في WebGL 1.0 لعرض مجسمات السيارات عالية التفاصيل
  const uintExt = gl.getExtension("OES_element_index_uint");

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
    uniform sampler2D uTex;
    uniform float uUseTex;
    uniform float uGloss;

    void main() {
      vec3 N = normalize(vNormal);
      vec3 L = normalize(uLightDir);
      vec3 V = normalize(uCamPos - vWorldPos);
      vec3 H = normalize(L + V);

      // لون السطح وشفافية الخامة (تُستخدم لتلاشي حواف الظل الواقعي بسلاسة)
      vec4 texSample = uUseTex > 0.5 ? texture2D(uTex, vUv) : vec4(1.0);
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

  const cubeGeo = createCubeGeometry();
  const cylGeo = createCylinderGeometry(20);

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

  function drawMesh(geo, modelMat, color, emissive = BLACK, alpha = 1.0, opts = null) {
    bindGeometry(geo);
    const useTex = Boolean(opts && opts.tex);
    const tex = useTex ? opts.tex : whiteTex;
    if (activeTex !== tex) {
      activeTex = tex;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
    }
    gl.uniform1i(meshLocs.uTex, 0);
    gl.uniform1f(meshLocs.uUseTex, useTex ? 1.0 : 0.0);
    gl.uniform1f(meshLocs.uGloss, opts && opts.gloss ? opts.gloss : 0.0);
    gl.uniformMatrix4fv(meshLocs.uModel, false, modelMat);
    gl.uniform3fv(meshLocs.uColor, color);
    gl.uniform3fv(meshLocs.uEmissive, emissive);
    gl.uniform1f(meshLocs.uAlpha, alpha);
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
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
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

    return { asphaltTex, parkingPTex, buildingTex, shopSignTex, plates, carShadowTex };
  }

  const procTex = createProceduralTextures();

  // =========================================================================
  // 4.5 محمّل مجسمات GLB النقي متعدد الخامات (Multi-Material Pure WebGL GLB)
  // =========================================================================
  // يدعم مصفوفات node.matrix، فهارس UINT32، الخامات المتعددة، الشفافية للزجاج،
  // وتلوين طلاء السيارة (Car_Paint_-_All_Colors) + تحريك العجلات الأربع!
  const CAR_MODEL_URLS = {
    realisticSedan: "models/realistic-sedan.glb",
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
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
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

    // قراءة جميع المواد (Materials) ودعم لون الطلاء والزجاج الشفاف والأضواء الحمراء
    const materials = (gltf.materials || []).map((mat) => {
      const pbr = mat.pbrMetallicRoughness || {};
      const bf = pbr.baseColorFactor || [1, 1, 1, 1];
      const name = mat.name || "";
      return {
        name,
        baseColor: [bf[0], bf[1], bf[2]],
        alpha: bf[3],
        alphaMode: mat.alphaMode || "OPAQUE",
        tex: pbr.baseColorTexture ? texToImage(pbr.baseColorTexture.index) : null,
        isPaint: /car_paint/i.test(name),
        isGlass: /glass_ext|window/i.test(name),
        isRedLight: /glass_-_red/i.test(name),
        isHeadlight: /headlight/i.test(name),
        isTire: /tire|rubber/i.test(name),
        isChrome: /chrome|stainless/i.test(name),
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
    return { nodes: gltf.nodes, sceneRoots, meshes, materials, texture: fallbackTex };
  }

  async function loadGLBModel(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    const arrayBuf = await res.arrayBuffer();
    return parseGLBArrayBuffer(arrayBuf, url);
  }

  // تحميل مجسمات السيارات الواقعية: يبدأ بالموديل المضمّن Base64 (يعمل مباشرة على file:// بدون Python أو سيرفر!)
  function preloadCarModels() {
    if (typeof window !== "undefined" && window.__EMBEDDED_GLB__ && window.__EMBEDDED_GLB__.realisticSedan) {
      try {
        const buf = base64ToArrayBuffer(window.__EMBEDDED_GLB__.realisticSedan);
        loadedCarModels.realisticSedan = parseGLBArrayBuffer(buf, "embedded:realisticSedan");
        // تحرير النص الخام من الذاكرة بعد بناء مصفوفات WebGL لتوفير الرام
        delete window.__EMBEDDED_GLB__.realisticSedan;
      } catch (err) {
        console.warn("Embedded realisticSedan decode failed:", err.message);
      }
    }

    // على بروتوكول file:// نتجاوز طلبات fetch() لمنع تحذيرات CORS غير الضرورية
    const isFileProtocol = typeof window !== "undefined" && window.location && window.location.protocol === "file:";
    if (isFileProtocol || typeof fetch !== "function") return;

    for (const [key, url] of Object.entries(CAR_MODEL_URLS)) {
      if (loadedCarModels[key]) continue;
      loadGLBModel(url)
        .then((model) => {
          loadedCarModels[key] = model;
        })
        .catch((err) => {
          console.warn(`GLB fallback active for ${key}:`, err.message);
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

  // قائمة المواقف الثمانية: 4 مشغولة + 4 فارغة متاحة للركن (N2, N4, W2, E2)
  const PARKING_BAYS = [
    // الصف الشمالي (السيارات تواجه -Z داخل الموقف، heading = 0)
    { id: "N1", x: -6.0,  z: -8.6, heading: 0,              occupied: true,  carColor: [0.76, 0.80, 0.86], style: "sedan" },
    { id: "N2", x: -2.0,  z: -8.6, heading: 0,              occupied: false },
    { id: "N3", x:  2.0,  z: -8.6, heading: 0,              occupied: true,  carColor: [0.14, 0.28, 0.56], style: "suv" },
    { id: "N4", x:  6.0,  z: -8.6, heading: 0,              occupied: false },

    // الصف الغربي (السيارة تواجه -X داخل الموقف، heading = +PI/2)
    { id: "W1", x: -11.4, z: -2.0, heading:  Math.PI / 2,   occupied: true,  carColor: [0.78, 0.14, 0.18], style: "hatch" },
    { id: "W2", x: -11.4, z:  2.6, heading:  Math.PI / 2,   occupied: false },

    // الصف الشرقي (السيارة تواجه +X داخل الموقف، heading = -PI/2)
    { id: "E1", x:  11.4, z: -2.0, heading: -Math.PI / 2,   occupied: true,  carColor: [0.84, 0.68, 0.28], style: "taxi" },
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

  // حدود خارجية لطريق الدخول حتى لا تخرج السيارة من المشهد
  const ROAD_BOUNDS = {
    minX: -15.0,
    maxX: 15.0,
    minZ: -12.6,
    maxZ: 21.0,
    approachHalfWidth: 3.3,
  };

  // مواقع الأشجار المحيطة بالموقف (زخرفة معمارية)
  const TREES = [
    [-19.0, -14.5, 1.15],
    [-19.5,  -4.0, 1.00],
    [-19.2,   7.5, 1.20],
    [-13.0,  16.5, 1.05],
    [ -7.5,  17.5, 0.95],
    [  7.8,  17.2, 1.10],
    [ 13.5,  16.2, 1.00],
    [ 19.2,   7.0, 1.20],
    [ 19.5,  -4.5, 1.00],
    [ 19.0, -14.8, 1.12],
    [ -9.0, -17.0, 1.05],
    [  0.0, -17.6, 1.25],
    [  9.2, -16.8, 1.00],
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
    maxSpeed: 9.2,
    maxReverse: -4.8,
    maxSteer: 0.62,
  };

  const state = {
    // حالة سيارة اللاعب (تبدأ أمام بوابة الجراج باتجاه الشمال)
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

    // الموقف المستهدف والركن التلقائي
    targetBayId: "N2",
    parkedBayId: null,
    autoPark: {
      active: false,
      bayId: null,
      waypoints: [],
      wpIndex: 0,
      shifting: false,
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
    steeringPad: document.getElementById("steering-wheel-pad"),
    steeringWheel: document.getElementById("steering-wheel"),
    gearShifter: document.getElementById("gear-shifter"),
    shiftBtns: Array.from(document.querySelectorAll("[data-set-gear]")),
    pedalBrake: document.getElementById("pedal-brake"),
    pedalGas: document.getElementById("pedal-gas"),

    btnDayNight: document.getElementById("btn-day-night"),
    btnShortcuts: document.getElementById("btn-shortcuts"),
    btnCloseShortcuts: document.getElementById("btn-close-shortcuts"),
    shortcutsModal: document.getElementById("shortcuts-modal"),
    btnResetCamera: document.getElementById("btn-reset-camera"),
    btnFullscreen: document.getElementById("btn-fullscreen"),
    btnToggleUI: document.getElementById("btn-toggle-ui"),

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

    // مزامنة ناقل الحركة (D / R)
    if (ui.gearShifter) {
      ui.gearShifter.setAttribute("data-gear", state.driveGear);
    }
    for (const btn of ui.shiftBtns) {
      btn.classList.toggle("active", btn.dataset.setGear === state.driveGear);
    }
  }

  function updateTelemetryHUD() {
    const absSpeed = Math.abs(state.car.speed);
    const kmh = Math.round(absSpeed * 4.2);
    ui.speedLabel.textContent = `${kmh} km/h`;

    let gear = "P";
    let gearCls = "gear-p";
    if (state.car.speed > 0.15) {
      gear = "D";
      gearCls = "gear-d";
    } else if (state.car.speed < -0.15) {
      gear = "R";
      gearCls = "gear-r";
    }
    ui.gearBadge.textContent = gear;
    ui.gearBadge.className = `gear-badge ${gearCls}`;

    // حساب عدد المواقف الفارغة (يتغير فور نجاح ركن سيارة اللاعب!)
    const freeCount = VACANT_BAYS.length - (state.parkedBayId ? 1 : 0);
    ui.spotsLabel.textContent = `${freeCount} / ${PARKING_BAYS.length} Free`;

    // شارة الحالة الرئيسية
    ui.statusChip.className = "glass-chip status-chip";
    if (state.collisionTimer > 0) {
      ui.statusChip.classList.add(state.collisionText === "Gate Closed" ? "is-gate" : "is-collision");
      ui.statusLabel.textContent = state.collisionText || "Collision!";
    } else if (state.autoPark.active) {
      ui.statusChip.classList.add("is-autoparking");
      const curWp = state.autoPark.waypoints[state.autoPark.wpIndex];
      const prefix = curWp && curWp.gear === "R" ? "Reversing Out" : "Auto-Parking";
      ui.statusLabel.textContent = `${prefix} → ${state.autoPark.bayId}`;
    } else if (state.parkedBayId) {
      ui.statusChip.classList.add("is-parked");
      ui.statusLabel.textContent = `Parked in ${state.parkedBayId} ✓`;
    } else if (absSpeed > 0.18) {
      ui.statusChip.classList.add("is-driving");
      ui.statusLabel.textContent = "Driving";
    } else if (!state.gateOpen && state.car.z > LOT.gateZ) {
      ui.statusChip.classList.add("is-gate");
      ui.statusLabel.textContent = "Gate Closed";
    } else {
      ui.statusLabel.textContent = "Ready";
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

    // حدود طريق الدخول خارج البوابة
    for (const p of corners) {
      if (p.z > ROAD_BOUNDS.maxZ) return { name: "Road Boundary" };
      if (p.z > LOT.gateZ + 0.6 && Math.abs(p.x) > ROAD_BOUNDS.approachHalfWidth && p.x > -4.0) {
        return { name: "Approach Curb" };
      }
      if (p.z > LOT.gateZ + 0.6 && p.x < -ROAD_BOUNDS.approachHalfWidth) {
        return { name: "Approach Curb" };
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
  // 10. نظام التحكم: البوابة، الركن التلقائي، إعادة الضبط، الإدخال
  // =========================================================================
  function toggleGate(forceState) {
    state.gateOpen = typeof forceState === "boolean" ? forceState : !state.gateOpen;
    // حفظ الجهة التي فُتحت منها البوابة حتى تُغلق تلقائيًا بعد عبور السيارة بالكامل
    state.gateOpenedFromSide = state.gateOpen ? getCarGateSide() : null;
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
    syncHUDButtons();
    if (!silent) {
      showToast("Auto-Park cancelled — manual control active", "info", 1800);
    }
  }

  /**
   * تبني مسار ركن ذكي ثنائي الغيار (رجوع للخلف R + قيادة للأمام D):
   * - إذا كانت السيارة خارج الجراج: تدخل عبر البوابة في مسار أمامي D.
   * - إذا كانت داخل موقف أو وسط الساحة: ترجع بظهرها أولًا (R) إلى محور الساحة الجنوبي
   *   المفتوح (z ≈ 7.6) لتنتهي ومقدمتها متجهة شمالًا، ثم تتبع المسار الأمامي المضمون
   *   AUTOPARK_PATHS نحو الموقف الجديد بدون أي تصادم أو دوران زائد.
   */
  function buildAutoParkWaypoints(bayId) {
    const car = state.car;
    const waypoints = [];

    // 1) الدخول من خارج الجراج عبر البوابة (غيار أمامي D)
    if (car.z > LOT.gateZ - 2.0) {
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
    // نُميل المؤخرة عكس اتجاه الموقف المستهدف حتى تتجه مقدمة السيارة تلقائيًا نحو الهدف
    const targetBay = BAY_MAP[bayId];
    const hubX = targetBay.x > 0 ? -1.6 : 1.6;

    if (car.z < -5.2 && Math.cos(car.yaw) > 0.2) {
      // الصف الشمالي: رجوع مستقيم حتى تتجاوز N1/N3 و E1/W1، ثم ارتداد ناعم نحو hubX
      waypoints.push({ x: car.x, z: 0.2, gear: "R" });
      waypoints.push({ x: hubX, z: 7.6, gear: "R" });
    } else if (car.x < -7.5 && Math.sin(car.yaw) > 0.2) {
      // الصف الغربي: رجوع مستقيم شرقًا بعيدًا عن W1، ثم ارتداد نحو hubX
      waypoints.push({ x: -5.2, z: car.z, gear: "R" });
      waypoints.push({ x: hubX, z: 7.6, gear: "R" });
    } else if (car.x > 7.5 && Math.sin(car.yaw) < -0.2) {
      // الصف الشرقي: رجوع مستقيم غربًا بعيدًا عن E1، ثم ارتداد نحو hubX
      waypoints.push({ x: 5.2, z: car.z, gear: "R" });
      waypoints.push({ x: hubX, z: 7.6, gear: "R" });
    } else if (car.z < 5.5) {
      // أي موضع آخر داخل الساحة: تراجع آمن نحو نقطة الانطلاق المفتوحة للحصول على مدى انعطاف كافٍ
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
    const startsInReverse = waypoints.length > 0 && waypoints[0].gear === "R";

    state.autoPark.active = true;
    state.autoPark.bayId = bayId;
    state.autoPark.waypoints = waypoints;
    state.autoPark.wpIndex = 0;
    state.autoPark.shifting = false;

    syncHUDButtons();
    showToast(
      startsInReverse ? `Reversing out → Bay ${bayId}...` : `Auto-Parking into Bay ${bayId}...`,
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
      // منطق القيادة الذاتية ثنائي الغيار (Pure-Pursuit للأمام D وللخلف R)
      const bay = BAY_MAP[state.autoPark.bayId];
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
        state.parkedBayId = bay.id;
        state.wasParked = true;
        syncHUDButtons();
        showToast(`Parked Successfully in Bay ${bay.id}! ✓`, "success", 3600);
      } else {
        state.autoPark.shifting = false;

        if (isReverse) {
          // في غيار الرجوع (R): نوجه مؤخرة السيارة (yaw + PI) نحو النقطة،
          // ونعكس إشارة المقود لأن السرعة السالبة في نموذج الدراجة تعكس اتجاه الدوران.
          const rearErr = shortestAngleDiff(car.yaw + Math.PI, desiredTravelAngle);
          const targetSteer = clamp(-rearErr * 1.9, -CAR_SPECS.maxSteer, CAR_SPECS.maxSteer);
          car.steerAngle = lerp(car.steerAngle, targetSteer, clamp(dt * 7.5, 0, 1));

          let targetSpeed = -clamp(dist * 1.3, 1.4, 3.2);
          if (Math.abs(rearErr) > 0.65) targetSpeed = Math.max(targetSpeed, -1.8);
          car.speed = lerp(car.speed, targetSpeed, clamp(dt * 3.8, 0, 1));
          car.braking = false;
          car.reversing = true;
        } else {
          // في غيار القيادة (D): نوجه مقدمة السيارة نحو النقطة ونمحاذيها تدريجيًا مع زاوية الموقف
          let desiredHeading = desiredTravelAngle;
          if (isFinalWp && dist < 2.2) {
            const blend = clamp((2.2 - dist) / 2.2, 0, 0.65);
            desiredHeading = desiredHeading + shortestAngleDiff(desiredHeading, bay.heading) * blend;
          }
          const angleErr = shortestAngleDiff(car.yaw, desiredHeading);
          const targetSteer = clamp(angleErr * 1.9, -CAR_SPECS.maxSteer, CAR_SPECS.maxSteer);
          car.steerAngle = lerp(car.steerAngle, targetSteer, clamp(dt * 7.5, 0, 1));

          // سرعة أبطأ عند المنعطفات الحادة وعند الاقتراب النهائي من الموقف
          let targetSpeed = isFinalWp ? clamp(dist * 1.45, 0.75, 3.6) : 4.2;
          if (Math.abs(angleErr) > 0.65) targetSpeed = Math.min(targetSpeed, 1.9);
          car.speed = lerp(car.speed, targetSpeed, clamp(dt * 3.5, 0, 1));
          car.braking = isFinalWp && dist < 1.3;
          car.reversing = false;
        }

        // تحديث الموضع والاتجاه (نموذج الدراجة Bicycle Model)
        const nextYaw = car.yaw + (car.speed / CAR_SPECS.wheelbase) * Math.tan(car.steerAngle) * dt;
        const nextX = car.x - Math.sin(nextYaw) * car.speed * dt;
        const nextZ = car.z - Math.cos(nextYaw) * car.speed * dt;

        const hit = findCollision(nextX, nextZ, nextYaw);
        if (hit && !hit.isGate) {
          // حماية إضافية: توقف آمن إذا واجهت عائقًا غير متوقع
          car.speed = 0;
          state.collisionTimer = 1.2;
          state.collisionText = hit.name;
          stopAutoPark(true);
          showToast(`Auto-Park stopped near ${hit.name}`, "warning", 2400);
        } else {
          car.x = nextX;
          car.z = nextZ;
          car.yaw = nextYaw;
          car.wheelSpin -= (car.speed * dt) / CAR_SPECS.wheelRadius;
        }
      }
    } else {
      // قيادة يدوية كاملة بواسطة الدركسيون والدواسات وناقل الحركة (D/R) أو لوحة المفاتيح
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
        car.speed = clamp(car.speed + (car.speed < 0 ? 13.0 : 6.2) * dt, CAR_SPECS.maxReverse, CAR_SPECS.maxSpeed);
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
        showToast(`Parked Successfully in Bay ${parkedIn}! ✓`, "success", 3400);
      } else if (!parkedIn && Math.abs(car.speed) > 0.5) {
        state.wasParked = false;
      }
    }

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

    // 4) تدوير صورة الدركسيون على الشاشة لتتزامن مع زاوية العجلات الأمامية (يدوي أو Auto-Park)
    if (ui.steeringWheel && ui.steeringWheel.style) {
      const wheelDeg = (-car.steerAngle / CAR_SPECS.maxSteer) * 145;
      ui.steeringWheel.style.transform = `rotate(${wheelDeg.toFixed(1)}deg)`;
    }
    if (ui.gearShifter) {
      const activeGear = state.autoPark.active && state.autoPark.waypoints[state.autoPark.wpIndex]?.gear === "R"
        ? "R"
        : (state.autoPark.active ? "D" : state.driveGear);
      ui.gearShifter.setAttribute("data-gear", activeGear);
      for (const btn of ui.shiftBtns) {
        btn.classList.toggle("active", btn.dataset.setGear === activeGear);
      }
    }

    // 5) تحديث موضع الكاميرا حسب الوضع المختار (Orbit / Chase / Top)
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

    /** ترسم سائقًا ثلاثي الأبعاد جالسًا خلف المقود يلف رأسه ويديه مع اتجاه التوجيه. */
    const drawDriver = (driverRoot, steer) => {
      const skinCol  = [0.88, 0.70, 0.56];
      const hairCol  = [0.12, 0.09, 0.07];
      const shirtCol = [0.18, 0.26, 0.38];
      const glassCol = [0.05, 0.06, 0.08];

      // الجذع والأكتاف
      drawCube(driverRoot, 0, 0.0, 0, 0.36, 0.34, 0.22, shirtCol);
      drawCube(driverRoot, 0, 0.13, 0, 0.44, 0.10, 0.20, shirtCol);
      // الرقبة
      drawCube(driverRoot, 0, 0.22, -0.01, 0.11, 0.09, 0.11, skinCol);

      // الرأس يدور قليلاً نحو اتجاه الانعطاف
      let headMat = mat4Translate(driverRoot, 0, 0.33, -0.01);
      headMat = mat4RotateY(headMat, steer * 0.45);
      drawCube(headMat, 0, 0, 0, 0.20, 0.22, 0.20, skinCol);
      // الشعر الداكن فوق الرأس وخلفه
      drawCube(headMat, 0, 0.09, 0.01, 0.21, 0.07, 0.21, hairCol);
      drawCube(headMat, 0, 0.02, 0.09, 0.20, 0.17, 0.04, hairCol);
      // نظارة شمسية أنيقة على الوجه
      drawCube(headMat, 0, 0.02, -0.105, 0.16, 0.055, 0.02, glassCol);

      // الذراعان واليدان ممتدتان نحو المقود وتتحركان مع التوجيه
      const lift = clamp(steer * 0.06, -0.05, 0.05);
      drawCube(driverRoot, -0.22, 0.06 + lift, -0.18, 0.09, 0.09, 0.30, shirtCol);
      drawCube(driverRoot, -0.16, 0.05 + lift, -0.34, 0.08, 0.08, 0.08, skinCol);
      drawCube(driverRoot,  0.22, 0.06 - lift, -0.18, 0.09, 0.09, 0.30, shirtCol);
      drawCube(driverRoot,  0.16, 0.05 - lift, -0.34, 0.08, 0.08, 0.08, skinCol);
    };

    // 1) مصفوفة الأصل (Root Matrix) للسيارة كاملة
    let root = mat4Identity();
    root = mat4Translate(root, x, 0, z);
    root = mat4RotateY(root, yaw);
    root = mat4Scale(root, wholeScale, wholeScale, wholeScale);

    // ظل سيارة واقعي ناعم الحواف يأخذ شكل السيدان المنحني وظلال العجلات الأربع ويتزحزح مع اتجاه الشمس
    const sunWorldX = -0.14;
    const sunWorldZ = -0.12;
    const cyaw = Math.cos(yaw);
    const syaw = Math.sin(yaw);
    const shLocalX = sunWorldX * cyaw - sunWorldZ * syaw;
    const shLocalZ = sunWorldX * syaw + sunWorldZ * cyaw;
    let shadowMat = mat4Translate(root, shLocalX, 0.016, shLocalZ);
    shadowMat = mat4Scale(shadowMat, 2.48, 0.004, 4.96);
    gl.depthMask(false);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    drawMesh(cubeGeo, shadowMat, [0.02, 0.03, 0.05], BLACK, lerp(0.95, 0.55, state.nightFactor), { tex: procTex.carShadowTex, gloss: 0.0 });
    gl.disable(gl.CULL_FACE);
    gl.depthMask(true);

    // 1.5) رسم السيدان الواقعية متعددة الخامات (realistic-sedan.glb) كخيار أول!
    const realSedan = loadedCarModels.realisticSedan;
    if (realSedan) {
      const s = CAR_MODEL_SCALES.realisticSedan;
      let modelRoot = mat4RotateY(root, Math.PI);
      modelRoot = mat4Scale(modelRoot, s, s, s);

      const opaqueQueue = [];
      const glassQueue = [];

      const collectNode = (nodeIdx, parentMat) => {
        const node = realSedan.nodes[nodeIdx];
        if (!node) return;
        const name = node.name || "";
        const isFrontWheel = name === "Wheel_LF" || name === "Wheel_RF";
        const isAnyWheel = isFrontWheel || name === "Wheel_LR" || name === "Wheel_RR";
        const isBodyRig = name === "car.Body_119";

        let m = parentMat;
        if (node.matrix) {
          m = mat4Multiply(m, node.matrix);
        } else {
          if (node.translation) m = mat4Translate(m, node.translation[0], node.translation[1], node.translation[2]);
          if (node.rotation) m = mat4Multiply(m, mat4FromQuat(node.rotation));
          if (node.scale) m = mat4Scale(m, node.scale[0], node.scale[1], node.scale[2]);
        }

        if (isAnyWheel) {
          if (isFrontWheel) m = mat4RotateY(m, steerAngle);
          m = mat4RotateX(m, -wheelSpin);
          m = mat4Scale(m, wheelsScale, wheelsScale, wheelsScale);
        } else if (isBodyRig) {
          m = mat4RotateX(m, -pitch);
          m = mat4RotateZ(m, -roll);
          m = mat4Scale(m, bodyScale, bodyScale, bodyScale);
        }

        if (typeof node.mesh === "number") {
          for (const prim of realSedan.meshes[node.mesh]) {
            const mat = prim.matIdx >= 0 ? realSedan.materials[prim.matIdx] : null;
            if (mat && mat.alphaMode === "BLEND") {
              glassQueue.push({ prim, m, mat });
            } else {
              opaqueQueue.push({ prim, m, mat });
            }
          }
        }
        if (node.children) {
          for (const childIdx of node.children) collectNode(childIdx, m);
        }
      };

      for (const rootIdx of realSedan.sceneRoots) collectNode(rootIdx, modelRoot);

      const paintCol = isPlayer ? [0.96, 0.97, 0.99] : color;
      const drawItem = ({ prim, m, mat }) => {
        if (!mat) {
          drawMesh(prim, m, paintCol, BLACK, 1.0, { gloss: 0.45 });
          return;
        }
        if (mat.isPaint) {
          drawMesh(prim, m, paintCol, BLACK, 1.0, { gloss: 0.85 });
        } else if (mat.isRedLight) {
          const em = (isPlayer && braking) ? [1.0, 0.15, 0.08] : ((isPlayer && lightsOn) ? [0.50, 0.05, 0.04] : [0.10, 0.01, 0.01]);
          drawMesh(prim, m, [0.92, 0.08, 0.08], em, mat.alphaMode === "BLEND" ? Math.max(0.75, mat.alpha) : 1.0, { gloss: 0.9 });
        } else if (mat.isHeadlight) {
          const em = (isPlayer && lightsOn) ? [0.95, 0.92, 0.75] : BLACK;
          const col = (isPlayer && lightsOn) ? [1.0, 0.98, 0.90] : mat.baseColor;
          drawMesh(prim, m, col, em, 1.0, { tex: mat.tex, gloss: 0.92 });
        } else if (mat.isGlass) {
          // تفتيح بسيط لشفافية زجاج سيارة اللاعب حتى يظهر السائق بوضوح من الخارج
          const glassAlpha = isPlayer ? Math.max(0.28, Math.min(0.42, mat.alpha)) : Math.max(0.45, Math.min(0.82, mat.alpha + 0.25));
          drawMesh(prim, m, [0.08, 0.12, 0.18], BLACK, glassAlpha, { gloss: 0.95 });
        } else if (mat.isTire) {
          drawMesh(prim, m, mat.tex ? WHITE : mat.baseColor, BLACK, 1.0, { tex: mat.tex, gloss: 0.1 });
        } else if (mat.isChrome) {
          drawMesh(prim, m, [0.85, 0.88, 0.92], BLACK, 1.0, { tex: mat.tex, gloss: 0.95 });
        } else {
          drawMesh(prim, m, mat.tex ? WHITE : mat.baseColor, BLACK, mat.alphaMode === "BLEND" ? mat.alpha : 1.0, { tex: mat.tex, gloss: 0.28 });
        }
      };

      // رسم الأجزاء المعتمة أولًا، ثم السائق داخل المقصورة، ثم الزجاج الشفاف، ثم لوحات الأرقام المصرية
      for (const item of opaqueQueue) drawItem(item);

      if (isPlayer) {
        let driverMat = mat4Translate(root, 0, 0, 0);
        driverMat = mat4RotateX(driverMat, pitch);
        driverMat = mat4RotateZ(driverMat, roll);
        driverMat = mat4Scale(driverMat, bodyScale, bodyScale, bodyScale);
        driverMat = mat4Translate(driverMat, -0.36, 0.64, -0.05);
        drawDriver(driverMat, steerAngle);
      }

      for (const item of glassQueue) drawItem(item);

      // لوحات الأرقام المصرية الأمامية والخلفية (متأثرة بميلان الهيكل والتحجيم)
      let plateRoot = mat4RotateX(root, pitch);
      plateRoot = mat4RotateZ(plateRoot, roll);
      plateRoot = mat4Scale(plateRoot, bodyScale, bodyScale, bodyScale);
      drawPlates(plateRoot, 0.56, 2.15, 0.36, -2.145);

      // إضاءة الأرضية أمام السيارة ليلًا + لمبة الرجوع للخلف الصغيرة المدمجة في الصدام الخلفي
      if (isPlayer) {
        if (lightsOn && state.nightFactor > 0.15) {
          const beamAlpha = 0.24 * state.nightFactor;
          drawCube(root, -0.60, 0.03, -4.65, 1.08, 0.01, 5.2, [1.0, 0.96, 0.78], [0.48, 0.45, 0.28], beamAlpha);
          drawCube(root,  0.60, 0.03, -4.65, 1.08, 0.01, 5.2, [1.0, 0.96, 0.78], [0.48, 0.45, 0.28], beamAlpha);
        }
        if (reversing) {
          drawCube(root, -0.28 * bodyScale, 0.72 * bodyScale, 1.96 * bodyScale, 0.10, 0.05, 0.02, [1.0, 1.0, 1.0], [0.85, 0.88, 0.95]);
          drawCube(root,  0.28 * bodyScale, 0.72 * bodyScale, 1.96 * bodyScale, 0.10, 0.05, 0.02, [1.0, 1.0, 1.0], [0.85, 0.88, 0.95]);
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

  /** ترسم أرضية الجراج الخرسانية الواقعية والطريق الخارجي والأسهم الصفراء الإرشادية. */
  function drawGroundAndRoads() {
    const I = mat4Identity();
    const grassCol = [0.34, 0.56, 0.30];
    const sidewalkCol = [0.76, 0.76, 0.74];
    const stripeCol = [0.95, 0.96, 0.98];
    const yellowCol = [0.98, 0.80, 0.12];

    // العشب المحيط الواسع
    drawCube(I, 0, -0.10, 0, 150, 0.12, 150, grassCol);

    // أرضية الخرسانة/الأسفلت الرئيسية بخامة واقعية (مع آثار إطارات وحبيبات حجرية)
    const lotTint = [0.82, 0.80, 0.77];
    let lotM = mat4Translate(I, 0, -0.02, 0);
    lotM = mat4Scale(lotM, 31.0, 0.04, 26.0);
    drawMesh(cubeGeo, lotM, lotTint, BLACK, 1.0, { tex: procTex.asphaltTex, gloss: 0.04 });

    // طريق الدخول الجنوبي من الخارج حتى البوابة بنفس خامة الأسفلت
    let roadM = mat4Translate(I, 0, -0.019, 17.5);
    roadM = mat4Scale(roadM, 6.8, 0.04, 9.0);
    drawMesh(cubeGeo, roadM, [0.74, 0.72, 0.70], BLACK, 1.0, { tex: procTex.asphaltTex, gloss: 0.04 });

    // رصيف خرساني على جانبي طريق الدخول
    drawCube(I, -3.75, 0.06, 17.5, 0.7, 0.16, 9.2, sidewalkCol);
    drawCube(I,  3.75, 0.06, 17.5, 0.7, 0.16, 9.2, sidewalkCol);

    // خطوط وسط متقطعة صفراء على طريق الدخول
    for (let z = 13.5; z <= 20.5; z += 2.2) {
      drawCube(I, 0, 0.008, z, 0.18, 0.01, 1.1, yellowCol);
    }

    // خط توقف أبيض أمام البوابة
    drawCube(I, 0, 0.009, 13.0, 6.2, 0.01, 0.30, stripeCol);

    // أسهم توجيهية صفراء واضحة مثل ألعاب ركن السيارات على الموبايل (برأس مثلث مائل)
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

  /** ترسم أعمدة الإنارة في زوايا الجراج والأشجار والمباني المحيطة. */
  function drawEnvironmentProps() {
    const I = mat4Identity();

    // 4 أعمدة إنارة في أركان الجراج
    const lampPosts = [
      [-14.6, -12.0,  1],
      [ 14.6, -12.0, -1],
      [-14.6,  10.4,  1],
      [ 14.6,  10.4, -1],
    ];
    const bulbEm = state.nightFactor > 0.15
      ? [0.95 * state.nightFactor, 0.88 * state.nightFactor, 0.58 * state.nightFactor]
      : BLACK;
    const bulbCol = state.nightFactor > 0.15 ? [1.0, 0.96, 0.82] : [0.88, 0.90, 0.94];

    for (const [lx, lz, dir] of lampPosts) {
      drawCube(I, lx, 0.25, lz, 0.42, 0.50, 0.42, [0.35, 0.39, 0.45]);
      drawCube(I, lx, 3.0, lz, 0.14, 5.5, 0.14, [0.28, 0.32, 0.38]);
      drawCube(I, lx + dir * 0.65, 5.7, lz, 1.4, 0.12, 0.18, [0.28, 0.32, 0.38]);
      drawCube(I, lx + dir * 1.15, 5.58, lz, 0.50, 0.14, 0.30, bulbCol, bulbEm);

      // هالة ضوء ناعمة على الأرض ليلًا أسفل كل عمود إنارة
      if (state.nightFactor > 0.2) {
        drawCube(I, lx + dir * 1.15, 0.014, lz, 5.2, 0.01, 5.2, [1.0, 0.92, 0.65], [0.28, 0.25, 0.14], 0.14 * state.nightFactor);
      }
    }

    // الأشجار المحيطة بالجراج
    for (const [tx, tz, sc] of TREES) {
      drawCube(I, tx, 0.9 * sc, tz, 0.42 * sc, 1.8 * sc, 0.42 * sc, [0.44, 0.30, 0.20]);
      drawCube(I, tx, 2.3 * sc, tz, 1.9 * sc, 1.4 * sc, 1.9 * sc, [0.22, 0.52, 0.26]);
      drawCube(I, tx, 3.3 * sc, tz, 1.3 * sc, 1.0 * sc, 1.3 * sc, [0.28, 0.60, 0.30]);
    }

    // أقماع المرور البرتقالية والبيضاء على جانبي طريق الدخول وحواف الجراج (بعيدًا عن مسارات Auto-Park)
    const drawTrafficCone = (cx, cz) => {
      drawCube(I, cx, 0.04, cz, 0.50, 0.08, 0.50, [0.96, 0.16, 0.08]);
      drawCube(I, cx, 0.22, cz, 0.34, 0.28, 0.34, [0.96, 0.20, 0.08]);
      drawCube(I, cx, 0.44, cz, 0.26, 0.16, 0.26, [0.97, 0.97, 0.98]);
      drawCube(I, cx, 0.60, cz, 0.20, 0.16, 0.20, [0.96, 0.20, 0.08]);
      drawCube(I, cx, 0.72, cz, 0.14, 0.08, 0.14, [0.97, 0.97, 0.98]);
    };
    const cones = [
      [-3.1, 14.2], [-3.1, 16.4], [-3.1, 18.6],
      [ 3.1, 14.2], [ 3.1, 16.4], [ 3.1, 18.6],
      [-8.3, -6.2], [-8.3, -8.8], [ 8.3, -6.2], [ 8.3, -8.8],
      [-14.2, -5.8], [14.2, -5.8], [-14.2, 6.2], [14.2, 6.2],
    ];
    for (const [cx, cz] of cones) drawTrafficCone(cx, cz);

    // الأبراج وناطحات السحاب بواجهة زجاجية واقعية في الخلفية
    for (const b of BUILDINGS) {
      let bm = mat4Translate(I, b.x, b.h * 0.5 - 0.1, b.z);
      bm = mat4Scale(bm, b.w, b.h, b.d);
      const bEm = state.nightFactor > 0.25 ? [0.06 * state.nightFactor, 0.06 * state.nightFactor, 0.04 * state.nightFactor] : BLACK;
      drawMesh(cubeGeo, bm, b.col, bEm, 1.0, { tex: procTex.buildingTex, gloss: 0.35 });
      drawCube(I, b.x, b.h - 0.02, b.z, b.w + 0.35, 0.28, b.d + 0.35, [0.58, 0.64, 0.72]);
    }
  }

  /** ترسم الإطار الكامل: السماء أولًا، ثم جميع مجسمات الموقف والسيارات. */
  function renderScene() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const height = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // 1) رسم السماء كخلفية كاملة مع تعطيل اختبار العمق مؤقتًا
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(skyProgram);
    gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
    gl.vertexAttribPointer(skyLocs.aPos, 2, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(skyLocs.aPos);
    gl.uniform1f(skyLocs.uSunOffset, Math.sin(state.cam.yaw * 0.5));
    gl.uniform1f(skyLocs.uNightFactor, state.nightFactor);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // 2) تفعيل اختبار العمق والشفافية لرسم المشهد ثلاثي الأبعاد
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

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
    gl.uniformMatrix4fv(meshLocs.uViewProj, false, viewProj);
    gl.uniform3fv(meshLocs.uLightDir, [0.55, 0.85, 0.42]);
    gl.uniform1f(meshLocs.uNightFactor, state.nightFactor);
    gl.uniform3fv(meshLocs.uCamPos, state.cam.eye);
    gl.uniform3fv(meshLocs.uFogColor, fogCol);

    // رسم البيئة الثابتة والمواقف
    drawGroundAndRoads();
    drawParkingBays();
    drawWallsBoothAndGate();
    drawEnvironmentProps();

    // رسم السيارات الـ 4 المركونة مسبقًا
    for (const bay of PARKING_BAYS) {
      if (!bay.occupied) continue;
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
    else if (k === "g" && !e.repeat) toggleGate();
    else if (k === "l" && !e.repeat) toggleLights();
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
  // ربط الدركسيون التفاعلي + ناقل الحركة (D/R) + دواسات الفرامل والبنزين للموبايل والتابلت
  // =========================================================================
  if (ui.steeringPad) {
    let steeringActive = false;
    let steeringPointerId = null;
    let wheelCenterX = 0;
    let wheelStartAngle = 0;

    const getSteerAngle = (clientX, clientY) => {
      const rect = ui.steeringPad.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      return Math.atan2(clientY - cy, clientX - cx);
    };

    ui.steeringPad.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (state.autoPark.active) stopAutoPark(false);
      steeringActive = true;
      steeringPointerId = e.pointerId;
      wheelCenterX = e.clientX;
      wheelStartAngle = getSteerAngle(e.clientX, e.clientY);
      state.input.wheelSteer = 0;
      ui.steeringPad.setPointerCapture?.(e.pointerId);
    });

    ui.steeringPad.addEventListener("pointermove", (e) => {
      if (!steeringActive || e.pointerId !== steeringPointerId) return;
      e.preventDefault();
      // نحسب الالتفاف سواء من زاوية اللمس حول المركز أو من السحب الأفقي لسهولة الاستخدام
      const dx = e.clientX - wheelCenterX;
      const angDiff = shortestAngleDiff(wheelStartAngle, getSteerAngle(e.clientX, e.clientY));
      const steerFromDrag = clamp(-dx / 68, -1, 1);
      const steerFromRot = clamp(-angDiff / 1.4, -1, 1);
      state.input.wheelSteer = Math.abs(steerFromDrag) >= Math.abs(steerFromRot) ? steerFromDrag : steerFromRot;
    });

    const releaseWheel = (e) => {
      if (e.pointerId !== steeringPointerId) return;
      steeringActive = false;
      steeringPointerId = null;
      state.input.wheelSteer = null;
    };
    ui.steeringPad.addEventListener("pointerup", releaseWheel);
    ui.steeringPad.addEventListener("pointercancel", releaseWheel);
  }

  // أزرار تبديل ناقل الحركة (D قدام / R ورا)
  for (const btn of ui.shiftBtns) {
    btn.addEventListener("click", () => {
      if (state.autoPark.active) stopAutoPark(false);
      state.driveGear = btn.dataset.setGear;
      syncHUDButtons();
      showToast(state.driveGear === "R" ? "Gear: R (Reverse)" : "Gear: D (Drive)", "info", 1100);
    });
  }

  // ربط دواستي الفرامل والبنزين بدعم اللمس المتعدد (Multi-Touch)
  const bindPedal = (el, key) => {
    if (!el) return;
    const press = (e) => {
      e.preventDefault();
      el.classList.add("is-active");
      setDriveInput(key, true);
    };
    const release = () => {
      el.classList.remove("is-active");
      setDriveInput(key, false);
    };
    el.addEventListener("pointerdown", press);
    el.addEventListener("pointerup", release);
    el.addEventListener("pointerleave", release);
    el.addEventListener("pointercancel", release);
  };
  bindPedal(ui.pedalBrake, "brake");
  bindPedal(ui.pedalGas, "gas");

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
  ui.btnDayNight.addEventListener("click", toggleDayNight);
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

  // لوحة منزلقات التحجيم (Scaling Matrix)
  ui.btnScaleToggle.addEventListener("click", () => {
    const isOpen = ui.scalePanelBody.classList.toggle("open");
    ui.btnScaleToggle.setAttribute("aria-expanded", String(isOpen));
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
