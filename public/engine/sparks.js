// CSS-based shimmer sparks for ritual.
// Glowing dots that drift outward with floaty, listless motion.

window.RitualSparks = (() => {
  "use strict";

  let container = null;
  let shimmer = 0;
  let warmth = 0;
  let pool = [];

  function init(containerEl) {
    container = containerEl;
    requestAnimationFrame(tick);
  }

  function apply(visual) {
    shimmer = visual.shimmer ?? 0;
    warmth  = visual.warmth  ?? 0;
  }

  function tick() {
    const rate = shimmer * 20;
    if (Math.random() < rate / 60) spawn();
    if (shimmer > 0.4 && Math.random() < (shimmer - 0.4) * 8 / 60) spawn();

    pool = pool.filter(s => s.alive);
    requestAnimationFrame(tick);
  }

  function spawn() {
    if (!container) return;

    const el = document.createElement("div");
    el.className = "ritual-spark";

    // Start position
    const angle = Math.random() * Math.PI * 2;
    const dist  = Math.pow(Math.random(), 0.5) * 32 * (0.25 + warmth * 0.75);
    const cx = 50 + Math.cos(angle) * dist;
    const cy = 50 + Math.sin(angle) * dist;
    el.style.left = cx + "%";
    el.style.top  = cy + "%";

    // Size
    const big  = Math.random() < 0.05;
    const size = big ? 4 + Math.random() * 5 : 1 + Math.random() * 2.5;
    el.style.width  = size + "px";
    el.style.height = size + "px";

    // Glow
    const glowR = big ? 14 : 4 + Math.random() * 3;
    el.style.boxShadow =
      `0 0 ${glowR}px ${glowR * 0.5}px rgba(120,210,255,0.7),` +
      `0 0 ${glowR * 2.5}px ${glowR}px rgba(50,140,255,0.2)`;

    container.appendChild(el);

    // Travel: much farther — 60 to 200px outward
    const travelDist = 60 + Math.random() * 140;
    const travelX = Math.cos(angle) * travelDist;
    const travelY = Math.sin(angle) * travelDist;

    // Floatiness: 0–1 per spark. Higher = more listless wander, slower, more sideways drift.
    const floatiness = Math.random();

    // Perpendicular wander — floatier sparks drift more sideways
    const wanderMag = (15 + Math.random() * 50) * (0.3 + floatiness * 0.7);
    const perpX = -Math.sin(angle) * wanderMag;
    const perpY =  Math.cos(angle) * wanderMag;
    const wanderDir = Math.random() < 0.5 ? 1 : -1;

    // Lifespan: 800ms to 8s. Floaty sparks live longer.
    const duration = 800 + floatiness * 4000 + Math.random() * 3200;

    const brightness = 0.35 + Math.random() * 0.65;

    const spark = { el, alive: true };
    pool.push(spark);

    // Floaty sparks: more keyframes for listless wandering
    // Less floaty: straighter outward path
    const outwardScale = 1.0 - floatiness * 0.4; // floaty sparks don't travel as far out, more sideways

    el.animate([
      {
        opacity: 0,
        transform: "translate(0,0) scale(0.15)",
      },
      {
        opacity: brightness * 0.7,
        transform: `translate(${travelX * 0.08 * outwardScale + perpX * wanderDir * 0.3}px, ${travelY * 0.08 * outwardScale + perpY * wanderDir * 0.3}px) scale(${big ? 1.3 : 1.05})`,
        offset: 0.1,
      },
      {
        opacity: brightness,
        transform: `translate(${travelX * 0.25 * outwardScale + perpX * wanderDir * 0.8}px, ${travelY * 0.25 * outwardScale + perpY * wanderDir * 0.8}px) scale(${big ? 1.5 : 1.15})`,
        offset: 0.25,
      },
      {
        opacity: brightness * 0.9,
        transform: `translate(${travelX * 0.45 * outwardScale - perpX * wanderDir * 0.4}px, ${travelY * 0.45 * outwardScale - perpY * wanderDir * 0.4}px) scale(1)`,
        offset: 0.45,
      },
      {
        opacity: brightness * 0.7,
        transform: `translate(${travelX * 0.65 * outwardScale + perpX * wanderDir * 0.5}px, ${travelY * 0.65 * outwardScale + perpY * wanderDir * 0.5}px) scale(0.9)`,
        offset: 0.65,
      },
      {
        opacity: brightness * 0.35,
        transform: `translate(${travelX * 0.85 * outwardScale - perpX * wanderDir * 0.2}px, ${travelY * 0.85 * outwardScale - perpY * wanderDir * 0.2}px) scale(0.5)`,
        offset: 0.85,
      },
      {
        opacity: 0,
        transform: `translate(${travelX * outwardScale}px, ${travelY * outwardScale}px) scale(0.1)`,
      },
    ], {
      duration,
      easing: "cubic-bezier(0.22, 0.61, 0.36, 1)",
    }).onfinish = () => {
      el.remove();
      spark.alive = false;
    };
  }

  return { init, apply };
})();
