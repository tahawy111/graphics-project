"use strict";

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
