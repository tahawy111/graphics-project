"use strict";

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
