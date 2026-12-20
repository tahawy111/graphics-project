"use strict";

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
