window.Gyro = (() => {
  const raw = { x: 0, y: 0, z: 0, active: false, source: "none" };
  const smoothed = { x: 0, y: 0, z: 0 };

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function onOrientation(e) {
    if (e.beta == null || e.gamma == null) return;
    raw.x = clamp(e.gamma / 35, -1, 1);
    raw.y = clamp(e.beta / 45, -1, 1);
    raw.z = clamp((e.alpha || 0) / 180 - 1, -1, 1);
    raw.active = true;
    raw.source = "gyro";
  }

  function onPointer(e) {
    if (raw.source === "gyro" && raw.active) return;
    raw.x = clamp((e.clientX / window.innerWidth - 0.5) * 2, -1, 1);
    raw.y = clamp((e.clientY / window.innerHeight - 0.5) * 2, -1, 1);
    raw.z = 0;
    raw.active = true;
    raw.source = "mouse";
  }

  function start() {
    window.addEventListener("deviceorientation", onOrientation, true);
    window.addEventListener("pointermove", onPointer, { passive: true });
    if (typeof DeviceOrientationEvent !== "undefined" &&
        typeof DeviceOrientationEvent.requestPermission === "function") {
      DeviceOrientationEvent.requestPermission().catch(() => {});
    }
  }

  function tick() {
    smoothed.x += (raw.x - smoothed.x) * 0.06;
    smoothed.y += (raw.y - smoothed.y) * 0.06;
    smoothed.z += (raw.z - smoothed.z) * 0.04;
    return smoothed;
  }

  return { start, tick, raw, smoothed };
})();
