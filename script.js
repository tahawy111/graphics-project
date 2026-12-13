// Immediately Invoked Function Expression (IIFE) to keep all WebGL state and helpers scoped privately.
(() => {
  "use strict";

  // =========================================================================
  // 1. WebGL Context Initialization
  // =========================================================================
  const canvas = document.getElementById("gl-canvas");
  // Request a WebGL context with anti-aliasing, opaque backbuffer (sky shader fills everything),
  // and high-performance GPU preference.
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
  // 2. 4x4 Matrix & Vector Math Library (Column-Major for WebGL / GLSL)
  // =========================================================================

  /** Creates or resets a 4x4 matrix to the identity matrix. */
  function mat4Identity(out = new Float32Array(16)) {
    out.fill(0);
    out[0] = 1;
    out[5] = 1;
    out[10] = 1;
    out[15] = 1;
    return out;
  }

  /** Returns a shallow copy of a 4x4 Float32Array matrix. */
  function mat4Clone(m) {
    return new Float32Array(m);
  }

  /** Multiplies two column-major 4x4 matrices: out = a * b. */
  function mat4Multiply(a, b, out = new Float32Array(16)) {
    const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
    const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
    const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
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

  /** Post-multiplies matrix m by a translation (x, y, z). */
  function mat4Translate(m, x, y, z) {
    const t = mat4Identity();
    t[12] = x;
    t[13] = y;
    t[14] = z;
    return mat4Multiply(m, t);
  }

  /** Post-multiplies matrix m by a non-uniform scale (x, y, z). */
  function mat4Scale(m, x, y, z) {
    const s = mat4Identity();
    s[0] = x;
    s[5] = y;
    s[10] = z;
    return mat4Multiply(m, s);
  }

  /** Post-multiplies matrix m by a rotation around the X axis (in radians). */
  function mat4RotateX(m, rad) {
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const r = mat4Identity();
    r[5] = c;
    r[6] = s;
    r[9] = -s;
    r[10] = c;
    return mat4Multiply(m, r);
  }

  /** Post-multiplies matrix m by a rotation around the Y axis (in radians). */
  function mat4RotateY(m, rad) {
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const r = mat4Identity();
    r[0] = c;
    r[2] = -s;
    r[8] = s;
    r[10] = c;
    return mat4Multiply(m, r);
  }

  /** Post-multiplies matrix m by a rotation around the Z axis (in radians). */
  function mat4RotateZ(m, rad) {
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const r = mat4Identity();
    r[0] = c;
    r[1] = s;
    r[4] = -s;
    r[5] = c;
    return mat4Multiply(m, r);
  }

  /** Builds a perspective projection matrix given vertical FOV (radians), aspect ratio, and near/far planes. */
  function mat4Perspective(fovRad, aspect, near, far) {
    const f = 1.0 / Math.tan(fovRad / 2);
    const nf = 1 / (near - far);
    const out = new Float32Array(16);
    out[0] = f / aspect;
    out[5] = f;
    out[10] = (far + near) * nf;
    out[11] = -1;
    out[14] = 2 * far * near * nf;
    return out;
  }

  /** Builds a view matrix looking from `eye` toward `target` with the given `up` vector. */
  function mat4LookAt(eye, target, up) {
    let zx = eye[0] - target[0];
    let zy = eye[1] - target[1];
    let zz = eye[2] - target[2];
    let len = Math.hypot(zx, zy, zz) || 1;
    zx /= len;
    zy /= len;
    zz /= len;

    let xx = up[1] * zz - up[2] * zy;
    let xy = up[2] * zx - up[0] * zz;
    let xz = up[0] * zy - up[1] * zx;
    len = Math.hypot(xx, xy, xz) || 1;
    xx /= len;
    xy /= len;
    xz /= len;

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

  /** Computes the inverse of a 4x4 matrix (used for 3D raycasting/picking); returns null if singular. */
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

  /** Multiplies a 4x4 column-major matrix `m` by a 4D vector `v` = [x, y, z, w]. */
  function transformVec4(m, v) {
    return [
      m[0] * v[0] + m[4] * v[1] + m[8]  * v[2] + m[12] * v[3],
      m[1] * v[0] + m[5] * v[1] + m[9]  * v[2] + m[13] * v[3],
      m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14] * v[3],
      m[3] * v[0] + m[7] * v[1] + m[11] * v[2] + m[15] * v[3],
    ];
  }

  // =========================================================================
  // 3. WebGL Shader Compilation & Programs
  // =========================================================================

  /** Compiles a vertex or fragment shader from GLSL source. */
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

  /** Links a vertex shader and fragment shader into a complete WebGLProgram. */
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

  // Sky dome / backdrop program: draws a full-screen quad at depth 0.999 with a
  // vertical sky gradient (horizon -> mid-sky -> zenith) and a subtle sun glow.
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
    void main() {
      float h = clamp(vUv.y, 0.0, 1.0);
      vec3 horizonCol = vec3(0.91, 0.96, 1.00);
      vec3 midSkyCol  = vec3(0.73, 0.88, 0.99);
      vec3 zenithCol  = vec3(0.49, 0.77, 0.98);

      vec3 col = mix(horizonCol, midSkyCol, smoothstep(0.0, 0.45, h));
      col = mix(col, zenithCol, smoothstep(0.35, 1.0, h));

      vec2 sunPos = vec2(0.72 + uSunOffset * 0.12, 0.78);
      float sunDist = length((vUv - sunPos) * vec2(1.4, 1.0));
      col += vec3(1.0, 0.96, 0.85) * exp(-sunDist * 4.5) * 0.25;

      gl_FragColor = vec4(col, 1.0);
    }
    `
  );

  // Infinite ground grid program: renders a large horizontal plane snapped around the camera
  // with anti-aliased minor (1m) and major (4m) grid lines that fade into distance fog.
  const gridProgram = createProgram(
    `
    attribute vec3 aPos;
    uniform mat4 uViewProj;
    uniform vec2 uGridOrigin;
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
    uniform vec3 uCamPos;
    uniform vec3 uFogColor;

    void main() {
      float dist = length(vWorldPos.xz - uCamPos.xz);

      float aaWidth = 0.02 + dist * 0.0032;

      vec2 minorCoord = abs(fract(vWorldPos.xz - 0.5) - 0.5);
      float minorLine = 1.0 - smoothstep(0.0, aaWidth, min(minorCoord.x, minorCoord.y));

      vec2 majorCoord = abs(fract(vWorldPos.xz * 0.25 - 0.5) - 0.5) * 4.0;
      float majorLine = 1.0 - smoothstep(0.0, aaWidth * 1.4, min(majorCoord.x, majorCoord.y));

      vec3 baseGround = vec3(0.920, 0.948, 0.975);
      vec3 minorCol   = vec3(0.750, 0.825, 0.915);
      vec3 majorCol   = vec3(0.560, 0.680, 0.840);

      vec3 col = mix(baseGround, minorCol, minorLine * 0.70);
      col = mix(col, majorCol, majorLine * 0.85);

      float fogFactor = smoothstep(14.0, 72.0, dist);
      col = mix(col, uFogColor, fogFactor);

      gl_FragColor = vec4(col, 1.0);
    }
    `
  );

  // Primary 3D mesh program: renders all unit-cube-based geometry (robot parts, buildings,
  // props, and the soft unlit radial ground shadow beneath the robot).
  const meshProgram = createProgram(
    `
    attribute vec3 aPos;
    attribute vec3 aNormal;
    uniform mat4 uModel;
    uniform mat4 uViewProj;
    varying vec3 vNormal;
    varying vec3 vWorldPos;
    varying vec3 vLocalPos;
    void main() {
      vec4 world = uModel * vec4(aPos, 1.0);
      vWorldPos = world.xyz;
      vLocalPos = aPos;
      vNormal = mat3(uModel) * aNormal;
      gl_Position = uViewProj * world;
    }
    `,
    `
    precision mediump float;
    varying vec3 vNormal;
    varying vec3 vWorldPos;
    varying vec3 vLocalPos;
    uniform vec3 uColor;
    uniform float uHighlight;
    uniform float uEmissive;
    uniform float uAlpha;
    uniform float uUnlit;
    uniform vec3 uCamPos;
    uniform vec3 uFogColor;

    void main() {
      // Special unlit mode used for the soft radial shadow disc under the robot
      if (uUnlit > 0.5) {
        float r = length(vLocalPos.xz * 2.0);
        float blur = exp(-r * r * 3.0) * smoothstep(1.0, 0.18, r);
        gl_FragColor = vec4(uColor, uAlpha * blur);
        return;
      }

      // Hemispheric ambient + directional diffuse + Blinn-Phong specular + Fresnel rim lighting
      vec3 N = normalize(vNormal);
      vec3 L = normalize(vec3(0.55, 0.95, 0.65));
      vec3 V = normalize(uCamPos - vWorldPos);
      vec3 H = normalize(L + V);

      float hemi = N.y * 0.5 + 0.5;
      vec3 ambient = mix(vec3(0.52, 0.54, 0.58), vec3(0.66, 0.72, 0.79), hemi);
      float diff = max(dot(N, L), 0.0) * 0.46;
      float spec = pow(max(dot(N, H), 0.0), 32.0) * 0.07;
      float rim  = pow(1.0 - max(dot(N, V), 0.0), 3.0) * 0.08;

      vec3 lit = uColor * (ambient + diff) + vec3(1.0, 0.98, 0.92) * spec + vec3(0.85, 0.93, 1.0) * rim;
      lit += uColor * uEmissive;
      lit = mix(lit, vec3(0.32, 0.68, 1.0), uHighlight);

      float dist = length(vWorldPos - uCamPos);
      float fogFactor = smoothstep(20.0, 82.0, dist);
      vec3 finalCol = mix(lit, uFogColor, fogFactor);

      gl_FragColor = vec4(finalCol, uAlpha);
    }
    `
  );

  // =========================================================================
  // 4. Static Geometry Buffers (Sky Quad, Ground Grid, Unit Cube)
  // =========================================================================

  // Full-screen 2D triangle pair covering clip space [-1, 1] for the sky backdrop
  const skyBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW
  );

  // Large horizontal ground quad centered at (0,0,0), shifted in shader by uGridOrigin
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

  // 24 vertices (4 per face so each face has its own flat normal) for a 1x1x1 unit cube centered at origin
  const cubePositions = new Float32Array([

    -0.5, -0.5,  0.5,   0.5, -0.5,  0.5,   0.5,  0.5,  0.5,  -0.5,  0.5,  0.5,

     0.5, -0.5, -0.5,  -0.5, -0.5, -0.5,  -0.5,  0.5, -0.5,   0.5,  0.5, -0.5,

    -0.5,  0.5,  0.5,   0.5,  0.5,  0.5,   0.5,  0.5, -0.5,  -0.5,  0.5, -0.5,

    -0.5, -0.5, -0.5,   0.5, -0.5, -0.5,   0.5, -0.5,  0.5,  -0.5, -0.5,  0.5,

     0.5, -0.5,  0.5,   0.5, -0.5, -0.5,   0.5,  0.5, -0.5,   0.5,  0.5,  0.5,

    -0.5, -0.5, -0.5,  -0.5, -0.5,  0.5,  -0.5,  0.5,  0.5,  -0.5,  0.5, -0.5,
  ]);

  // Outward-facing surface normals for each of the 6 cube faces
  const cubeNormals = new Float32Array([
     0,  0,  1,   0,  0,  1,   0,  0,  1,   0,  0,  1,
     0,  0, -1,   0,  0, -1,   0,  0, -1,   0,  0, -1,
     0,  1,  0,   0,  1,  0,   0,  1,  0,   0,  1,  0,
     0, -1,  0,   0, -1,  0,   0, -1,  0,   0, -1,  0,
     1,  0,  0,   1,  0,  0,   1,  0,  0,   1,  0,  0,
    -1,  0,  0,  -1,  0,  0,  -1,  0,  0,  -1,  0,  0,
  ]);

  // 36 triangle indices (2 triangles per face * 6 faces)
  const cubeIndices = new Uint16Array([
     0,  1,  2,   0,  2,  3,
     4,  5,  6,   4,  6,  7,
     8,  9, 10,   8, 10, 11,
    12, 13, 14,  12, 14, 15,
    16, 17, 18,  16, 18, 19,
    20, 21, 22,  20, 22, 23,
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

  // Cache attribute and uniform locations once at startup to avoid per-frame lookups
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
  // 5. Simulation State (Robot Pose, Camera Orbit, Picking, Active Inputs)
  // =========================================================================
  const FOG_COLOR = [0.91, 0.96, 1.0];

  // Articulated robot position, joint angles (radians), walk cycle, and per-group scales
  const robotState = {
    x: 0,
    z: 0,
    groundY: 0,
    facingYaw: 0,
    targetFacingYaw: 0,
    headYaw: 0,
    torsoTwist: 0,
    torsoLean: 0,
    rightArmAngle: 0,
    leftArmAngle: 0,
    rightElbowAngle: -0.18,
    leftElbowAngle: -0.18,
    rightLegAngle: 0,
    leftLegAngle: 0,
    rightKneeAngle: 0,
    leftKneeAngle: 0,
    walking: false,
    returningToIdle: false,
    walkPhase: 0,
    bobY: 0,
    scale: {
      whole: 1.0,
      head: 1.0,
      body: 1.0,
      arms: 1.0,
      legs: 1.0,
    },
  };

  // Tracks which side (Left "L" or Right "R") is targeted by the dock's Arm/Elbow/Leg buttons
  const sideSelection = {
    arm: "R",
    elbow: "R",
    leg: "R",
  };

  // Spherical orbit camera state with smooth damping, inertia, follow target, and mouse parallax
  const cameraState = {
    yaw: 0.24,
    pitch: 0.19,
    dist: 8.2,
    targetYaw: 0.24,
    targetPitch: 0.19,
    targetDist: 8.2,
    velYaw: 0,
    velPitch: 0,
    followX: 0,
    followZ: 0,
    parallaxYaw: 0,
    parallaxPitch: 0,
    targetParallaxYaw: 0,
    targetParallaxPitch: 0,
    currentEye: [0, 2, 8],
    currentViewProj: mat4Identity(),
  };

  // Stores hovered/selected robot part IDs and per-frame inverse model matrices for raycasting
  const pickState = {
    hoveredId: null,
    selectedId: null,
    hitBoxes: [],
  };

  // Active held UI buttons, D-pad analog swipe vector, and held keyboard keys
  const activeHolds = new Set();
  const dpadSwipe = { x: 0, y: 0, active: false };
  const activeKeys = new Set();

  /** Converts a CSS hex color string (e.g. "#2563eb") into normalized [r, g, b] floats in [0, 1]. */
  function hexRgb(hex) {
    const clean = hex.replace("#", "");
    const n = parseInt(clean, 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  // =========================================================================
  // 6. Static 3D Neighborhood Environment & Obstacle Registration
  // =========================================================================
  const envBoxes = [];   // Pre-transformed static boxes rendered every frame
  const obstacles = [];  // Axis-aligned 2D bounding boxes (XZ plane) for robot collision

  /** Registers a 2D axis-aligned collision box centered at (cx, cz) with size (sx, sz). */
  function addObstacle(cx, cz, sx, sz) {
    obstacles.push({
      minX: cx - sx * 0.5,
      maxX: cx + sx * 0.5,
      minZ: cz - sz * 0.5,
      maxZ: cz + sz * 0.5,
    });
  }

  /** Pre-computes the model matrix for a static environment box and queues it for rendering. */
  function addEnvBox(x, y, z, sx, sy, sz, hex, emissive = 0, ry = 0) {
    let m = mat4Identity();
    m = mat4Translate(m, x, y, z);
    if (ry !== 0) m = mat4RotateY(m, ry);
    m = mat4Scale(m, sx, sy, sz);
    envBoxes.push({ model: m, color: hexRgb(hex), emissive });
  }

  /** Procedurally constructs the neighborhood: roads, crosswalks, sidewalks, park, houses, shops, cars, trees, lamps, and benches. */
  function buildNeighborhoodStreet() {
    // Main east-west asphalt road
    addEnvBox(0, 0.008, 0.55, 160, 0.016, 5.2, "#1E232A");

    // Two north-south cross streets at x = -17.5 and x = +17.5 with lane dashes, edge lines, and crosswalks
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

    // Helper to build a residential house with foundation, stepped roof, chimney, door, and 4-sided windows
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

    // Helper to build a commercial storefront with an illuminated roof sign, striped awning, and display windows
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

    // Helper to build a stylized parked car with chassis, cabin, windshields, 4 wheels, headlights, and taillights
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

    // Helper to build a 3-light traffic signal pole at street intersections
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

    // Helper to build a stylized two-tier leafy tree with a trunk obstacle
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

    // Helper to build a street lamp post with a glowing warm bulb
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

    // Helper to build a wooden park bench with metal legs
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

  // Populate the static world geometry and collision obstacles once at startup
  buildNeighborhoodStreet();

  // =========================================================================
  // 7. Mesh Rendering & Hierarchical Articulated Robot
  // =========================================================================

  /**
   * Draws a single unit cube transformed by `modelMatrix` with the given material options.
   * If `pickMeta` is provided, its inverse model matrix is recorded for 3D raycast picking.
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

  /** Returns the blue highlight blend factor for a robot part (stronger when selected, subtle when hovered). */
  function partHighlight(partId) {
    if (pickState.selectedId === partId) return 0.36;
    if (pickState.hoveredId === partId) return 0.20;
    return 0.0;
  }

  // Robot material color palette
  const COL_ARMOR_WHITE = hexRgb("#F4F7FC");
  const COL_ARMOR_SOFT  = hexRgb("#E5ECF6");
  const COL_ACCENT_BLUE = hexRgb("#6BB8FF");
  const COL_CYAN_GLOW   = hexRgb("#38D9F5");
  const COL_JOINT_WARM  = hexRgb("#FBBF77");
  const COL_VISOR_SLATE = hexRgb("#4C6682");
  const COL_JOINT_METAL = hexRgb("#CBD5E1");

  /**
   * Renders the hierarchical 3D robot from root -> pelvis/torso -> head -> arms -> legs.
   * Each joint inherits its parent's transform matrix, enabling realistic articulated motion.
   */
  function drawRobot() {
    // Clear previous frame's picking hitboxes before rebuilding them from current transforms
    pickState.hitBoxes.length = 0;

    const sWhole = robotState.scale.whole;
    const sHead  = robotState.scale.head;
    const sBody  = robotState.scale.body;
    const sArms  = robotState.scale.arms;
    const sLegs  = robotState.scale.legs;

    // Root transform: world position (including ground elevation & walk bob), facing yaw, and whole-robot scale
    let root = mat4Identity();
    root = mat4Translate(root, robotState.x, robotState.groundY + robotState.bobY, robotState.z);
    root = mat4RotateY(root, robotState.facingYaw);
    root = mat4Scale(root, sWhole, sWhole, sWhole);

    // Compute hip height from leg segment lengths so feet stay planted on the ground
    const thighLen = 0.42 * sLegs;
    const shinLen  = 0.40 * sLegs;
    const footH    = 0.14 * sLegs;
    const hipY     = thighLen + shinLen + footH + 0.06 * sLegs;

    // Upper-body pivot at the waist: applies torso twist (Y) and forward lean (X)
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

    // --- Head Assembly (pivots around neck base by headYaw) ---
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

    // --- Arm Hierarchy: Shoulder Pivot -> Upper Arm -> Elbow Pivot -> Forearm -> Hand ---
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

    // --- Leg Hierarchy: Hip Pivot -> Thigh -> Knee Pivot -> Shin -> Foot ---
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

  /** Draws a soft, unlit, alpha-blended radial shadow disc directly beneath the robot. */
  function drawRobotShadow() {
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);

    const sWhole = robotState.scale.whole;
    const shrink = 1.0 - Math.min(0.22, robotState.bobY * 1.1);
    let m = mat4Identity();
    m = mat4Translate(m, robotState.x, robotState.groundY + 0.030, robotState.z);
    m = mat4RotateY(m, robotState.facingYaw);
    m = mat4Scale(m, 1.90 * sWhole * shrink, 0.002, 1.35 * sWhole * shrink);
    drawMeshBox(m, COL_ROBOT_SHADOW, { alpha: 0.28, unlit: 1.0 });

    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  // =========================================================================
  // 8. Responsive Canvas Sizing & Display Listeners
  // =========================================================================
  let aspect = 16 / 9;

  /** Matches the WebGL drawing buffer to CSS pixels * clamped DPR and updates aspect ratio. */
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
  // 9. 3D Raycasting & Robot Part Selection (Picking)
  // =========================================================================

  /** Unprojects 2D client coordinates into a 3D world-space ray { origin, dir }. */
  function rayFromClient(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = 1 - ((clientY - rect.top) / rect.height) * 2;

    const invVP = mat4Invert(cameraState.currentViewProj);
    if (!invVP) return null;

    const pNear = transformVec4(invVP, [ndcX, ndcY, -1, 1]);
    const pFar  = transformVec4(invVP, [ndcX, ndcY,  1, 1]);
    if (Math.abs(pNear[3]) < 1e-6 || Math.abs(pFar[3]) < 1e-6) return null;

    const origin = [pNear[0] / pNear[3], pNear[1] / pNear[3], pNear[2] / pNear[3]];
    const farPt  = [pFar[0] / pFar[3], pFar[1] / pFar[3], pFar[2] / pFar[3]];
    const dir = [farPt[0] - origin[0], farPt[1] - origin[1], farPt[2] - origin[2]];
    const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    return {
      origin,
      dir: [dir[0] / len, dir[1] / len, dir[2] / len],
    };
  }

  /**
   * Slab-method ray/AABB intersection in the box's local unit-cube space [-0.5, 0.5]^3.
   * Transforms the world ray by `invModel` so oriented boxes are tested without OBB math.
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

  /** Casts a ray from (clientX, clientY) and returns the closest hit robot part, or null. */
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
  // 10. HUD DOM References & UI Synchronization Helpers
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

  /** Updates the "Selected:" chip text in the top bar from pickState.selectedId. */
  function updateSelectedChip() {
    const match = pickState.hitBoxes.find((b) => b.id === pickState.selectedId);
    selectedPartLabel.textContent = match ? match.label : "None";
  }

  /** Updates L/R side toggle state and active button styling for arm, elbow, or leg controls. */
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

  /** Positions and displays the hover tooltip near the cursor for a picked robot part. */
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
  // 11. Canvas Pointer, Touch Pinch-Zoom, Wheel Zoom & Parallax Input
  // =========================================================================
  const pointers = new Map(); // Active pointer IDs -> { x, y } for multi-touch tracking
  let isDragging = false;
  let dragMoved = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let lastDragX = 0;
  let lastDragY = 0;
  let lastPinchDist = 0;

  /** Computes Euclidean distance between the first two active touch pointers for pinch-to-zoom. */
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
  // 12. Math, Collision Detection & Smooth Obstacle-Sliding Movement
  // =========================================================================

  /** Clamps `v` to the inclusive range [min, max]. */
  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  /** Returns the signed shortest angular difference (in [-PI, PI]) from `current` to `target`. */
  function shortestAngleDiff(current, target) {
    let diff = (target - current + Math.PI) % (Math.PI * 2);
    if (diff < 0) diff += Math.PI * 2;
    return diff - Math.PI;
  }

  /** Frame-rate-independent exponential smoothing toward `target`. */
  function dampTowards(current, target, speed, dt) {
    return current + (target - current) * (1 - Math.exp(-speed * dt));
  }

  const ROBOT_RADIUS = 0.44; // Horizontal collision radius of the robot in world units
  let lastSlideSign = 1;     // Remembers last tangent slide direction to prevent oscillation

  /** Returns the first obstacle AABB overlapping the circle at (x, z), or null if clear. */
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

  /** Returns true if a circle at (x, z) intersects any registered obstacle. */
  function isCircleBlocked(x, z, radius = ROBOT_RADIUS) {
    return findFirstBlockingObstacle(x, z, radius) !== null;
  }

  /** Iteratively pushes the robot out of any overlapping obstacle AABBs (up to 3 passes). */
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
   * Moves the robot by (dx, dz), resolves collisions, and if blocked head-on,
   * smoothly slides tangentially around the obstacle edge.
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

  /** Returns the ground surface height (sidewalk/lawn/park step) at world (x, z). */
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
  // 13. Procedural Walk Cycle & Manual Joint Controls
  // =========================================================================

  /** Computes sinusoidal leg, knee, arm, elbow, torso, and vertical-bob angles for a walk phase. */
  function applyWalkPose(phase, strideFactor = 1.0) {
    const s = Math.sin(phase);
    const c = Math.cos(phase);
    robotState.rightLegAngle = s * 0.52 * strideFactor;
    robotState.leftLegAngle = -s * 0.52 * strideFactor;
    robotState.rightKneeAngle = Math.max(0, -c) * 0.62 * strideFactor;
    robotState.leftKneeAngle = Math.max(0, c) * 0.62 * strideFactor;
    robotState.rightArmAngle = -s * 0.42 * strideFactor;
    robotState.leftArmAngle = s * 0.42 * strideFactor;
    robotState.rightElbowAngle = -0.24 - Math.max(0, -s) * 0.42 * strideFactor;
    robotState.leftElbowAngle = -0.24 - Math.max(0, s) * 0.42 * strideFactor;
    robotState.bobY = Math.abs(s) * 0.055 * strideFactor;
    robotState.torsoTwist = s * 0.08 * strideFactor;
    robotState.torsoLean = 0.06 * strideFactor;
  }

  /** Applies a continuous joint-rotation action (from dock buttons or Q/E keys) scaled by dt. */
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

  // Bind pointer hold/release on all joint control buttons (.ctrl-btn)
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

  /** Highlights the matching D-pad arrow buttons based on active directional input. */
  function syncDpadVisuals(dirInput) {
    document.querySelectorAll(".dpad-btn[data-move]").forEach((btn) => {
      const dir = btn.dataset.move;
      const active = Boolean(dirInput[dir]);
      btn.classList.toggle("is-pressed", active);
    });
  }

  // Bind unified swipe/drag & center-tap auto-walk on both floating and compact D-pads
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

  // Bind L / R side-selector pills in the bottom dock
  document.querySelectorAll(".side-toggle").forEach((toggle) => {
    const group = toggle.dataset.sideGroup;
    toggle.querySelectorAll(".side-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        setSideToggle(group, btn.dataset.side);
      });
    });
  });

  // =========================================================================
  // 14. Autonomous Waypoint Patrol (Auto-Walk)
  // =========================================================================

  // Closed loop of neighborhood waypoints (roads, sidewalks, and park) with optional pause durations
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

  /** Toggles autonomous waypoint walking on/off and resets steering/stuck timers. */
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

  /** Syncs the top status chip, Walk/Stop dock button, and D-pad center LED with walk state. */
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
  // 15. Reset, Part Scaling Sliders, Mobile Sheet & Modal Controls
  // =========================================================================

  /** Resets robot position, joint angles, scales, selection, and walk state to defaults. */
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

  /** Resets camera orbit yaw, pitch, distance, and parallax back to the hero framing. */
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

  // Map each scale slider & output element to its corresponding key in robotState.scale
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

  // Mobile portrait bottom-sheet: supports vertical swipe-to-collapse and tap-to-toggle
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

  // Mobile portrait category tabs (Move / Head / Arms / Legs)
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

  /** Shows or hides the HUD overlay (toggled via H key or eye button). */
  function toggleUI() {
    const hidden = uiOverlay.classList.toggle("ui-hidden");
    if (hidden) partTooltip.classList.remove("visible");
  }
  document.getElementById("btn-toggle-ui").addEventListener("click", toggleUI);

  /** Enters or exits browser fullscreen mode. */
  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }
  document.getElementById("btn-fullscreen").addEventListener("click", toggleFullscreen);

  /** Opens or closes the keyboard/mouse shortcuts modal. */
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
  // 16. Keyboard Input Handling (WASD, Arrows, Q/E, Space, R, H, F, ?)
  // =========================================================================

  // Maps physical key codes, Latin keys, and Arabic keyboard layout equivalents to 4 movement directions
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
  // 17. Main Simulation & WebGL Render Loop
  // =========================================================================
  let lastTime = performance.now();
  let wasManualMoving = false;

  /** Advances physics/animation by `dt` and renders Sky -> Ground Grid -> World -> Shadow -> Robot. */
  function renderFrame(now) {
    // Clamp delta time to 50ms max to prevent huge jumps after tab switching
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    // 1. Apply held joint-control buttons and Q/E head rotation
    for (const action of activeHolds) {
      applyAction(action, dt);
    }
    if (activeKeys.has("KeyQ") || activeKeys.has("q")) applyAction("head-left", dt);
    if (activeKeys.has("KeyE") || activeKeys.has("e")) applyAction("head-right", dt);

    // 2. Resolve camera-relative manual movement (from keyboard or D-pad swipe)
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
      // Project screen-space input onto camera forward/right vectors on the XZ plane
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

      // 3. Autonomous waypoint patrol with fan-ray obstacle avoidance and stuck detection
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

    // 4. Smoothly rotate robot toward targetFacingYaw and adapt groundY to sidewalks/lawns
    const yawDiff = shortestAngleDiff(robotState.facingYaw, robotState.targetFacingYaw);
    robotState.facingYaw += yawDiff * (1 - Math.exp(-11 * dt));

    const targetGroundY = getGroundElevation(robotState.x, robotState.z);
    robotState.groundY = dampTowards(robotState.groundY, targetGroundY, 12, dt);

    // 5. Update limb pose: either active walk cycle or smooth return to neutral idle pose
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

    // 6. Update camera inertia, damped orbit/zoom/parallax, and smooth robot-follow target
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

    const isPortrait = aspect < 0.85;
    const effectiveDist = cameraState.dist / Math.max(0.72, Math.min(1.0, aspect * 1.15));
    const targetY = (isPortrait ? 0.88 : 1.08) + robotState.groundY;
    const target = [cameraState.followX, targetY, cameraState.followZ];

    const effYaw = cameraState.yaw + cameraState.parallaxYaw;
    const effPitch = clamp(cameraState.pitch + cameraState.parallaxPitch, 0.04, 1.2);

    const eye = [
      target[0] + effectiveDist * Math.cos(effPitch) * Math.sin(effYaw),
      target[1] + effectiveDist * Math.sin(effPitch),
      target[2] + effectiveDist * Math.cos(effPitch) * Math.cos(effYaw),
    ];

    cameraState.currentEye = eye;

    const proj = mat4Perspective((44 * Math.PI) / 180, aspect, 0.1, 160);
    const view = mat4LookAt(eye, target, [0, 1, 0]);
    const viewProj = mat4Multiply(proj, view);
    cameraState.currentViewProj = viewProj;

    // 7. WebGL Render Passes
    gl.clearColor(FOG_COLOR[0], FOG_COLOR[1], FOG_COLOR[2], 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // Pass A: Sky backdrop (depth test disabled so 3D scene draws on top)
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.useProgram(skyProgram);
    gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
    gl.enableVertexAttribArray(skyLoc.aPos);
    gl.vertexAttribPointer(skyLoc.aPos, 2, gl.FLOAT, false, 0, 0);
    gl.uniform1f(skyLoc.uSunOffset, Math.sin(effYaw));
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // Pass B: Infinite ground grid snapped to 4m increments around the camera follow point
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

    // Pass C: Static neighborhood boxes, robot ground shadow, and articulated robot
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
