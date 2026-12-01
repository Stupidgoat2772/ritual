(function (global) {
  "use strict";

  var context = null;
  var master = null;
  var drones = [];
  var running = false;
  var stopTimer = null;

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function getContext() {
    if (context) return context;

    var AudioContext = global.AudioContext || global.webkitAudioContext;
    if (!AudioContext) return null;

    context = new AudioContext();
    master = context.createGain();
    master.gain.value = 0;
    master.connect(context.destination);
    return context;
  }

  function disposeDrones() {
    drones.forEach(function (drone) {
      try {
        drone.oscillator.stop();
      } catch (error) {
        /* Oscillators may already be stopped during rapid toggles. */
      }
      drone.oscillator.disconnect();
      drone.gain.disconnect();
    });
    drones = [];
  }

  function createDrones() {
    var ctx = getContext();
    if (!ctx || drones.length) return;

    var count = 2 + Math.floor(Math.random() * 2);
    var base = randomBetween(60, 92);

    for (var i = 0; i < count; i += 1) {
      var oscillator = ctx.createOscillator();
      var gain = ctx.createGain();
      var targetGain = randomBetween(0.02, 0.08);

      oscillator.type = i % 2 === 0 ? "sine" : "triangle";
      oscillator.frequency.value = Math.min(200, base * (i + 1) + randomBetween(-4, 9));
      oscillator.detune.value = randomBetween(-8, 8);
      gain.gain.value = 0;

      oscillator.connect(gain);
      gain.connect(master);
      oscillator.start();
      gain.gain.linearRampToValueAtTime(targetGain, ctx.currentTime + randomBetween(1.8, 3.2));

      drones.push({
        oscillator: oscillator,
        gain: gain,
      });
    }
  }

  function init() {
    return Boolean(getContext());
  }

  function start() {
    var ctx = getContext();
    if (!ctx) return Promise.resolve(false);

    clearTimeout(stopTimer);
    if (!drones.length) createDrones();

    return ctx.resume().then(function () {
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setValueAtTime(master.gain.value, ctx.currentTime);
      master.gain.linearRampToValueAtTime(1, ctx.currentTime + 1.5);
      running = true;
      return true;
    });
  }

  function stop() {
    var ctx = getContext();
    if (!ctx || !running) return;

    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setValueAtTime(master.gain.value, ctx.currentTime);
    master.gain.linearRampToValueAtTime(0, ctx.currentTime + 1.2);

    clearTimeout(stopTimer);
    stopTimer = setTimeout(disposeDrones, 1300);
    running = false;
  }

  global.AudioEngine = {
    init: init,
    start: start,
    stop: stop,
  };
})(window);
