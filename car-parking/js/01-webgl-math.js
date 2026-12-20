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
  throw new Error("WebGL is not supported in this browser.");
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
