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

  // البرنامج الرئيسي لرسم المجسمات ثلاثية الأبعاد بالإضاءة والانبعاث الضوئي والضباب
  const meshProgram = createProgram(
    `
    attribute vec3 aPos;
    attribute vec3 aNormal;
    uniform mat4 uModel;
    uniform mat4 uViewProj;
    varying vec3 vNormal;
    varying vec3 vWorldPos;

    void main() {
      vec4 worldPos = uModel * vec4(aPos, 1.0);
      vWorldPos = worldPos.xyz;
      // تحويل المتجه العمودي للسطح ليواكب دوران المجسم
      vNormal = normalize(mat3(uModel) * aNormal);
      gl_Position = uViewProj * worldPos;
    }
    `,
    `
    precision mediump float;
    varying vec3 vNormal;
    varying vec3 vWorldPos;

    uniform vec3 uColor;
    uniform vec3 uEmissive;
    uniform vec3 uLightDir;
    uniform float uNightFactor;
    uniform vec3 uCamPos;
    uniform vec3 uFogColor;
    uniform float uAlpha;

    void main() {
      vec3 N = normalize(vNormal);
      vec3 L = normalize(uLightDir);
      vec3 V = normalize(uCamPos - vWorldPos);
      vec3 H = normalize(L + V);

      // إضاءة محيطية نصف كروية (تختلف بين النهار والليل)
      float hemi = N.y * 0.5 + 0.5;
      vec3 daySkyAmb    = vec3(0.62, 0.70, 0.80);
      vec3 dayGroundAmb = vec3(0.36, 0.38, 0.40);
      vec3 nightSkyAmb    = vec3(0.20, 0.25, 0.38);
      vec3 nightGroundAmb = vec3(0.10, 0.12, 0.18);

      vec3 ambient = mix(
        mix(dayGroundAmb, daySkyAmb, hemi),
        mix(nightGroundAmb, nightSkyAmb, hemi),
        uNightFactor
      );

      // إضاءة منتشرة (Diffuse) ولمعان خفيف (Blinn-Phong Specular)
      float diff = max(dot(N, L), 0.0);
      vec3 lightCol = mix(vec3(0.95, 0.93, 0.88), vec3(0.45, 0.55, 0.78), uNightFactor);
      float specStrength = mix(0.18, 0.24, uNightFactor);
      float spec = pow(max(dot(N, H), 0.0), 28.0) * specStrength * diff;

      // دمج الإضاءة مع لون السطح + الإشعاع الذاتي (مثل المصابيح وأضواء الفرامل وإشارات المواقف)
      vec3 lit = uColor * (ambient * 0.72 + lightCol * diff * 0.68) + vec3(spec) + uEmissive;

      // ضباب مسافة لدمج حواف البيئة مع الأفق بسلاسة
      float dist = length(vWorldPos.xz - uCamPos.xz);
      float fogFactor = smoothstep(32.0, 96.0, dist);
      vec3 finalCol = mix(lit, uFogColor, fogFactor);

      gl_FragColor = vec4(finalCol, uAlpha);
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
    uModel: gl.getUniformLocation(meshProgram, "uModel"),
    uViewProj: gl.getUniformLocation(meshProgram, "uViewProj"),
    uColor: gl.getUniformLocation(meshProgram, "uColor"),
    uEmissive: gl.getUniformLocation(meshProgram, "uEmissive"),
    uLightDir: gl.getUniformLocation(meshProgram, "uLightDir"),
    uNightFactor: gl.getUniformLocation(meshProgram, "uNightFactor"),
    uCamPos: gl.getUniformLocation(meshProgram, "uCamPos"),
    uFogColor: gl.getUniformLocation(meshProgram, "uFogColor"),
    uAlpha: gl.getUniformLocation(meshProgram, "uAlpha"),
  };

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

    return { posBuf, normBuf, idxBuf, count: indices.length };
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

    return { posBuf, normBuf, idxBuf, count: indices.length };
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

  // دوال مساعدة سريعة لربط ورسم المكعب والأسطوانة
  let activeGeo = null;
  function bindGeometry(geo) {
    if (activeGeo === geo) return;
    activeGeo = geo;
    gl.bindBuffer(gl.ARRAY_BUFFER, geo.posBuf);
    gl.vertexAttribPointer(meshLocs.aPos, 3, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(meshLocs.aPos);

    gl.bindBuffer(gl.ARRAY_BUFFER, geo.normBuf);
    gl.vertexAttribPointer(meshLocs.aNormal, 3, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(meshLocs.aNormal);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, geo.idxBuf);
  }

  const BLACK = [0, 0, 0];

  function drawMesh(geo, modelMat, color, emissive = BLACK, alpha = 1.0) {
    bindGeometry(geo);
    gl.uniformMatrix4fv(meshLocs.uModel, false, modelMat);
    gl.uniform3fv(meshLocs.uColor, color);
    gl.uniform3fv(meshLocs.uEmissive, emissive);
    gl.uniform1f(meshLocs.uAlpha, alpha);
    gl.drawElements(gl.TRIANGLES, geo.count, gl.UNSIGNED_SHORT, 0);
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
    { id: "N1", x: -6.0,  z: -8.6, heading: 0,              occupied: true,  carColor: [0.76, 0.79, 0.83], style: "sedan" },
    { id: "N2", x: -2.0,  z: -8.6, heading: 0,              occupied: false },
    { id: "N3", x:  2.0,  z: -8.6, heading: 0,              occupied: true,  carColor: [0.85, 0.62, 0.16], style: "suv" },
    { id: "N4", x:  6.0,  z: -8.6, heading: 0,              occupied: false },

    // الصف الغربي (السيارة تواجه -X داخل الموقف، heading = +PI/2)
    { id: "W1", x: -11.4, z: -2.0, heading:  Math.PI / 2,   occupied: true,  carColor: [0.76, 0.16, 0.19], style: "hatch" },
    { id: "W2", x: -11.4, z:  2.6, heading:  Math.PI / 2,   occupied: false },

    // الصف الشرقي (السيارة تواجه +X داخل الموقف، heading = -PI/2)
    { id: "E1", x:  11.4, z: -2.0, heading: -Math.PI / 2,   occupied: true,  carColor: [0.35, 0.42, 0.50], style: "coupe" },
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

  // إضافة الصناديق المحيطة بالسيارات المركونة مسبقًا لقائمة العوائق
  for (const bay of PARKING_BAYS) {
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

    // نظام الكاميرا (3 أوضاع: orbit / chase / top)
    cam: {
      mode: "orbit",
      yaw: 0.42,
      pitch: 0.48,
      distance: 19.5,
      targetYaw: 0.42,
      targetPitch: 0.48,
      targetDistance: 19.5,
      eye: [8, 12, 28],
      target: [0, 0.8, 6],
    },

    // حالة مفاتيح القيادة والـ D-Pad
    input: {
      forward: false,
      backward: false,
      left: false,
      right: false,
      brake: false,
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
    driveBtns: Array.from(document.querySelectorAll("[data-drive]")),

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

  function resetCamera() {
    state.cam.mode = "orbit";
    state.cam.targetYaw = 0.42;
    state.cam.targetPitch = 0.48;
    state.cam.targetDistance = 19.5;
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
      // قيادة يدوية كاملة بواسطة لوحة المفاتيح أو أزرار الـ D-Pad
      if (state.input.forward) throttle += 1;
      if (state.input.backward) throttle -= 1;
      if (state.input.left) steerInput += 1;
      if (state.input.right) steerInput -= 1;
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

    if (cam.mode === "chase") {
      // كاميرا تتبع السيارة من الخلف والأعلى بسلاسة
      const dist = 9.0;
      const height = 4.4;
      desiredEye = [
        car.x + Math.sin(car.yaw) * dist,
        height,
        car.z + Math.cos(car.yaw) * dist,
      ];
      desiredTarget = [
        car.x - Math.sin(car.yaw) * 2.2,
        1.1,
        car.z - Math.cos(car.yaw) * 2.2,
      ];
    } else if (cam.mode === "top") {
      // كاميرا علوية لمساعدة الركن (رؤية شاملة للموقف)
      desiredTarget = [car.x * 0.45, 0.0, car.z * 0.45 + 1.0];
      desiredEye = [desiredTarget[0], 29.0, desiredTarget[2] + 3.2];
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
    } = opts;

    // 1) مصفوفة الأصل (Root Matrix) للسيارة كاملة
    let root = mat4Identity();
    root = mat4Translate(root, x, 0, z);
    root = mat4RotateY(root, yaw);
    root = mat4Scale(root, wholeScale, wholeScale, wholeScale);

    // ظل تلامس خفيف أسفل السيارة (يرسخها بصريًا على الأسفلت)
    drawCube(root, 0, 0.015, 0, 2.24, 0.01, 4.56, [0.05, 0.07, 0.10], BLACK, 0.38);

    // 2) مصفوفة الهيكل (ابن للـ Root ويتأثر بمقياس Body وميلان التسارع/المنعطفات)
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

  /** ترسم أرضية الجراج والطريق الخارجي والعشب المحيط والخطوط الإرشادية. */
  function drawGroundAndRoads() {
    const I = mat4Identity();
    const grassCol = [0.36, 0.62, 0.33];
    const asphaltCol = [0.21, 0.23, 0.27];
    const asphaltDark = [0.17, 0.19, 0.23];
    const sidewalkCol = [0.76, 0.78, 0.80];
    const stripeCol = [0.94, 0.95, 0.96];
    const yellowCol = [0.95, 0.76, 0.18];

    // العشب المحيط الواسع
    drawCube(I, 0, -0.10, 0, 150, 0.12, 150, grassCol);

    // أرضية الأسفلت الرئيسية للجراج
    drawCube(I, 0, -0.02, 0, 31.0, 0.04, 26.0, asphaltCol);

    // طريق الدخول الجنوبي من الخارج حتى البوابة
    drawCube(I, 0, -0.019, 17.5, 6.8, 0.04, 9.0, asphaltDark);
    // رصيف خرساني خفيف على جانبي طريق الدخول
    drawCube(I, -3.75, 0.06, 17.5, 0.7, 0.16, 9.2, sidewalkCol);
    drawCube(I,  3.75, 0.06, 17.5, 0.7, 0.16, 9.2, sidewalkCol);

    // خطوط وسط متقطعة صفراء على طريق الدخول
    for (let z = 13.5; z <= 20.5; z += 2.2) {
      drawCube(I, 0, 0.008, z, 0.18, 0.01, 1.1, yellowCol);
    }

    // خط توقف أبيض أمام البوابة
    drawCube(I, 0, 0.009, 13.0, 6.2, 0.01, 0.30, stripeCol);

    // أسهم توجيهية بيضاء في الممر الرئيسي
    drawCube(I, 0, 0.009, 6.5, 0.26, 0.01, 2.2, stripeCol);
    drawCube(I, -0.35, 0.009, 5.4, 0.72, 0.01, 0.24, stripeCol);
    drawCube(I,  0.35, 0.009, 5.4, 0.72, 0.01, 0.24, stripeCol);

    drawCube(I, 0, 0.009, -1.0, 0.26, 0.01, 2.0, stripeCol);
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

      // تلوين أرضية الموقف الفارغ (أخضر لامع عند نجاح الركن، وأزرق متوهج للموقف المستهدف)
      if (isParkedHere) {
        drawCube(m, 0, 0.010, 0, LOT.bayWidth - 0.18, 0.01, LOT.bayDepth - 0.18, [0.14, 0.72, 0.36], [0.06, 0.42, 0.18], 0.55);
      } else if (isTarget) {
        drawCube(m, 0, 0.010, 0, LOT.bayWidth - 0.18, 0.01, LOT.bayDepth - 0.18, [0.20, 0.52, 0.98], [0.08 * pulse, 0.26 * pulse, 0.55 * pulse], 0.36);
      } else if (!bay.occupied) {
        drawCube(m, 0, 0.008, 0, LOT.bayWidth - 0.18, 0.01, LOT.bayDepth - 0.18, [0.18, 0.46, 0.32], BLACK, 0.22);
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

    // كشك الحارس بجانب البوابة
    const bx = -5.4, bz = 12.4;
    drawCube(I, bx, 0.10, bz, 2.3, 0.20, 2.3, capCol);
    drawCube(I, bx, 1.30, bz, 2.0, 2.20, 2.0, [0.92, 0.94, 0.96]);
    // نوافذ الكشك (مضيئة بخفة ليلًا)
    const winEm = state.nightFactor > 0.2 ? [0.42 * state.nightFactor, 0.36 * state.nightFactor, 0.20 * state.nightFactor] : BLACK;
    drawCube(I, bx + 1.01, 1.50, bz, 0.05, 0.85, 1.35, [0.22, 0.36, 0.52], winEm);
    drawCube(I, bx, 1.50, bz + 1.01, 1.35, 0.85, 0.05, [0.22, 0.36, 0.52], winEm);
    // سقف الكشك البارز
    drawCube(I, bx, 2.50, bz, 2.55, 0.22, 2.55, [0.18, 0.34, 0.62]);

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

    // المباني في الخلفية
    for (const b of BUILDINGS) {
      drawCube(I, b.x, b.h * 0.5 - 0.1, b.z, b.w, b.h, b.d, b.col);
      drawCube(I, b.x, b.h - 0.02, b.z, b.w + 0.35, 0.28, b.d + 0.35, [0.58, 0.64, 0.72]);
      // نوافذ مضيئة خفيفة في الوضع الليلي
      if (state.nightFactor > 0.25) {
        for (let wy = 3; wy < b.h - 2; wy += 3.2) {
          drawCube(I, b.x - b.w * 0.22, wy, b.z + b.d * 0.5 + 0.04, 1.3, 1.1, 0.08, [0.95, 0.86, 0.56], [0.6 * state.nightFactor, 0.52 * state.nightFactor, 0.24 * state.nightFactor]);
          drawCube(I, b.x + b.w * 0.22, wy, b.z + b.d * 0.5 + 0.04, 1.3, 1.1, 0.08, [0.95, 0.86, 0.56], [0.6 * state.nightFactor, 0.52 * state.nightFactor, 0.24 * state.nightFactor]);
        }
      }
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

  // ربط أزرار الـ D-Pad للقيادة المستمرة باللمس أو الماوس
  for (const btn of ui.driveBtns) {
    const action = btn.dataset.drive;
    const press = (e) => {
      e.preventDefault();
      btn.classList.add("is-active");
      setDriveInput(action, true);
    };
    const release = () => {
      btn.classList.remove("is-active");
      setDriveInput(action, false);
    };
    btn.addEventListener("pointerdown", press);
    btn.addEventListener("pointerup", release);
    btn.addEventListener("pointerleave", release);
    btn.addEventListener("pointercancel", release);
  }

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
  ui.btnResetCamera.addEventListener("click", resetCamera);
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

  // ضبط الحالة الأولية وتشغيل الحلقة
  syncHUDButtons();
  updateTelemetryHUD();
  requestAnimationFrame(frame);
})();
