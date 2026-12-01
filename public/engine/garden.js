window.Garden = (() => {
  const KEY = "ritual.garden.v1";
  const DAY = 86400000;

  const STAGES = [
    { id: "barren",        min: 0,  tendrils: 0,  particles: 0,   warmth: 0.05, shimmer: 0.15 },
    { id: "germination",   min: 1,  tendrils: 2,  particles: 6,   warmth: 0.12, shimmer: 0.22 },
    { id: "sprouting",     min: 4,  tendrils: 5,  particles: 14,  warmth: 0.20, shimmer: 0.32 },
    { id: "rooting",       min: 8,  tendrils: 9,  particles: 28,  warmth: 0.34, shimmer: 0.44 },
    { id: "canopy",        min: 15, tendrils: 15, particles: 48,  warmth: 0.48, shimmer: 0.58 },
    { id: "bloom",         min: 31, tendrils: 22, particles: 76,  warmth: 0.64, shimmer: 0.72 },
    { id: "radiance",      min: 61, tendrils: 30, particles: 110, warmth: 0.82, shimmer: 0.88 },
    { id: "transcendence", min: 90, tendrils: 42, particles: 160, warmth: 1.0,  shimmer: 1.0  },
  ];

  let state = null;
  const listeners = [];

  function todayKey(d) {
    d = d || new Date();
    return d.getFullYear() + "-" +
      String(d.getMonth() + 1).padStart(2, "0") + "-" +
      String(d.getDate()).padStart(2, "0");
  }

  function daysBetween(a, b) {
    return Math.max(0, Math.round((new Date(b + "T00:00:00") - new Date(a + "T00:00:00")) / DAY));
  }

  function stageIndex(days) {
    let idx = 0;
    for (let i = 0; i < STAGES.length; i++) {
      if (days >= STAGES[i].min) idx = i;
    }
    return idx;
  }

  function load() {
    try {
      state = JSON.parse(localStorage.getItem(KEY) || "null");
    } catch (e) {
      state = null;
    }
    if (!state) state = { completions: {}, currentStreak: 0, lifetimeMax: 0, lastCompleted: null };
    if (!state.today || state.today.key !== todayKey()) {
      state.today = { key: todayKey(), studyRead: false, chapterFinished: false };
    }
    recalculate();
  }

  function save() {
    localStorage.setItem(KEY, JSON.stringify(state));
    listeners.forEach((fn) => fn(getVisual()));
  }

  function recalculate() {
    const keys = Object.keys(state.completions).sort();
    if (!keys.length) {
      state.currentStreak = 0;
      return;
    }
    let cursor = todayKey();
    if (!state.completions[cursor]) {
      const last = keys[keys.length - 1];
      if (daysBetween(last, cursor) <= 1) cursor = last;
    }
    let streak = 0;
    while (state.completions[cursor]) {
      streak++;
      const d = new Date(cursor + "T00:00:00");
      d.setDate(d.getDate() - 1);
      cursor = todayKey(d);
    }
    state.currentStreak = streak;
    state.lifetimeMax = Math.max(state.lifetimeMax || 0, streak);
  }

  function completeIfReady() {
    const t = state.today;
    if (t.studyRead && t.chapterFinished && !state.completions[t.key]) {
      state.completions[t.key] = { ts: Date.now() };
      state.lastCompleted = t.key;
      recalculate();
    }
  }

  function markStudyRead() {
    state.today.studyRead = true;
    completeIfReady();
    save();
  }

  function markChapterFinished() {
    state.today.chapterFinished = true;
    completeIfReady();
    save();
  }

  function getStage() {
    recalculate();
    const days = state.currentStreak;
    const last = state.lastCompleted;
    if (last) {
      const missed = daysBetween(last, todayKey());
      if (missed >= 3) {
        const ci = stageIndex(days);
        const floor = state.lifetimeMax > 0 ? 1 : 0;
        return STAGES[Math.max(floor, ci - (missed - 2))];
      }
    }
    return STAGES[stageIndex(days)];
  }

  function getVisual() {
    const stage = getStage();
    return {
      id: stage.id,
      tendrils: stage.tendrils,
      particles: stage.particles,
      warmth: stage.warmth,
      shimmer: stage.shimmer,
      streak: state.currentStreak,
      lifetimeMax: state.lifetimeMax,
      todayStudy: state.today.studyRead,
      todayChapter: state.today.chapterFinished,
      todayComplete: !!state.completions[todayKey()],
    };
  }

  function onChange(fn) {
    listeners.push(fn);
  }

  load();
  return { markStudyRead, markChapterFinished, getStage, getVisual, onChange, STAGES };
})();
