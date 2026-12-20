"use strict";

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
