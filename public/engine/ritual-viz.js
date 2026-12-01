// ritual-viz.js
// Bridges Garden state → butterchurn visualizer.
// butterchurn reacts to audio FFT — we inject a synthetic signal
// scaled by garden warmth to control visual intensity without any user audio.
//
// Usage:
//   RitualViz.init(butterchurnVizInstance);
//   Garden.onChange(RitualViz.apply);
//   RitualViz.apply(Garden.getVisual()); // initial apply

window.RitualViz = (() => {
  "use strict";

  let viz       = null;
  let audioCtx  = null;
  let gainBass  = null;
  let gainMid   = null;
  let cycleTimer = null;

  // Per-stage config. gain drives butterchurn intensity via FFT signal amplitude.
  // blendTime controls preset transition smoothness.
  // cycleMs > 0 enables auto-advance of presets (0 = locked, let it breathe).
  const STAGE_CFG = {
    barren:        { gainBass: 0.04, gainMid: 0.01, blendTime: 10.0, cycleMs: 0       },
    germination:   { gainBass: 0.10, gainMid: 0.03, blendTime: 8.0,  cycleMs: 0       },
    sprouting:     { gainBass: 0.20, gainMid: 0.06, blendTime: 6.0,  cycleMs: 120000  },
    rooting:       { gainBass: 0.35, gainMid: 0.12, blendTime: 5.0,  cycleMs: 90000   },
    canopy:        { gainBass: 0.52, gainMid: 0.20, blendTime: 3.5,  cycleMs: 60000   },
    bloom:         { gainBass: 0.68, gainMid: 0.30, blendTime: 2.5,  cycleMs: 40000   },
    radiance:      { gainBass: 0.82, gainMid: 0.42, blendTime: 2.0,  cycleMs: 25000   },
    transcendence: { gainBass: 1.00, gainMid: 0.58, blendTime: 1.5,  cycleMs: 15000   },
  };

  // Must be called inside a user gesture (the AudioContext resume constraint).
  // vizInstance: butterchurn visualizer already created by the caller.
  function init(vizInstance, sharedContext) {
    viz = vizInstance;

    audioCtx = sharedContext || new AudioContext(); // one context for everything

    // Bass oscillator — 28Hz, subsonic. Gives butterchurn a low-end signal to react to.
    const oscBass = audioCtx.createOscillator();
    oscBass.type = "sine";
    oscBass.frequency.value = 28;

    // Mid oscillator — 600Hz. Drives mid-register visual activity.
    const oscMid = audioCtx.createOscillator();
    oscMid.type = "sine";
    oscMid.frequency.value = 600;

    gainBass = audioCtx.createGain();
    gainMid  = audioCtx.createGain();
    gainBass.gain.value = STAGE_CFG.barren.gainBass;
    gainMid.gain.value  = STAGE_CFG.barren.gainMid;

    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 2048;

    // Mute node — keeps the AudioContext alive without routing to speakers
    const mute = audioCtx.createGain();
    mute.gain.value = 0;

    oscBass.connect(gainBass);
    oscMid.connect(gainMid);
    gainBass.connect(analyser);
    gainMid.connect(analyser);
    analyser.connect(mute);
    mute.connect(audioCtx.destination);

    oscBass.start();
    oscMid.start();

    viz.connectAudio(analyser);
  }

  function apply(visual) {
    if (!gainBass || !viz) return;

    const cfg = STAGE_CFG[visual.id] ?? STAGE_CFG.barren;
    const now = audioCtx.currentTime;
    const ramp = 3.0; // seconds to ramp to new gain level

    gainBass.gain.setTargetAtTime(cfg.gainBass, now, ramp);
    gainMid.gain.setTargetAtTime(cfg.gainMid,  now, ramp);

    // Reset auto-cycle timer
    clearInterval(cycleTimer);
    if (cfg.cycleMs > 0) {
      cycleTimer = setInterval(() => {
        viz.loadPreset?.(null, cfg.blendTime); // butterchurn advances on null preset
      }, cfg.cycleMs);
    }
  }

  return { init, apply };
})();
