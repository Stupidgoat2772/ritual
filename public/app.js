(() => {
  let gl = null;
  let gardenState = null;
  let activeScreen = "study";

  function qs(id) {
    return document.getElementById(id);
  }

  function setScreen(name) {
    activeScreen = name;
    document.querySelectorAll(".screen").forEach((screen) => {
      screen.classList.toggle("active", screen.id === "screen-" + name);
    });
    document.querySelectorAll(".nav-btn").forEach((button) => {
      button.classList.toggle("active", button.dataset.screen === name);
    });
    const overlay = qs("overlay");
    if (overlay) overlay.scrollTop = 0;
  }

  function wireNav() {
    document.querySelectorAll(".nav-btn").forEach((button) => {
      button.addEventListener("click", () => setScreen(button.dataset.screen));
    });
  }

  function initVisuals() {
    const canvas = qs("gl-canvas");
    if (!canvas || !window.Ambient) return;
    gl = window.Ambient.init(canvas);
    if (!gl) return;
    window.LivingLight && window.LivingLight.init(gl);
    window.CrossRenderer && window.CrossRenderer.init(gl);
    window.TendrilSystem && window.TendrilSystem.init(gl);
    window.ParticleSystem && window.ParticleSystem.init(gl);
  }

  function animate(time) {
    const gyro = window.Gyro ? window.Gyro.tick() : { x: 0, y: 0, z: 0 };
    gardenState = window.Garden ? window.Garden.getVisual() : gardenState;
    if (gl && window.Ambient) {
      window.Ambient.render(time, gyro);
      const w = gl.drawingBufferWidth;
      const h = gl.drawingBufferHeight;
      window.LivingLight && window.LivingLight.render(gl, time, w, h, gyro, gardenState ? gardenState.warmth : 0);
      window.CrossRenderer && window.CrossRenderer.render(gl, time, w, h, gyro, gardenState);
      window.TendrilSystem && window.TendrilSystem.render(gl, time, w, h, gyro, gardenState);
      window.ParticleSystem && window.ParticleSystem.render(gl, time, w, h, gardenState);
    }
    if (window.Shimmer) window.Shimmer.tick(time, gardenState ? gardenState.shimmer : 0.15);
    requestAnimationFrame(animate);
  }

  function markStudyRead() {
    if (window.Garden) {
      window.Garden.markStudyRead();
      gardenState = window.Garden.getVisual();
    }
  }

  function markChapterFinished() {
    if (window.Garden) {
      window.Garden.markChapterFinished();
      gardenState = window.Garden.getVisual();
    }
  }

  function openVerse(parsed) {
    if (!parsed || !window.Reader) return;
    if (window.Reader.navigateTo(parsed.book, parsed.chapter, parsed.verse)) {
      setScreen("read");
    }
  }

  function initAudioUnlock() {
    if (!window.AudioEngine) return;
    window.AudioEngine.init();
    const start = () => {
      window.AudioEngine.start();
      window.removeEventListener("pointerdown", start);
      window.removeEventListener("keydown", start);
    };
    window.addEventListener("pointerdown", start, { passive: true });
    window.addEventListener("keydown", start);
  }

  function refreshCompletionButtons(nextState) {
    const state = nextState || (window.Garden ? window.Garden.getVisual() : null);
    const study = qs("btn-study-done");
    const chapter = qs("btn-chapter-done");
    if (study && state && state.todayStudy) {
      study.classList.add("done");
      study.textContent = "Study read";
    }
    if (chapter && state && state.todayChapter) {
      chapter.classList.add("done");
      chapter.textContent = "Chapter complete";
    }
  }

  function boot() {
    gardenState = window.Garden ? window.Garden.getVisual() : {
      tendrils: 0,
      particles: 0,
      warmth: 0.05,
      shimmer: 0.15,
    };
    if (window.Garden) window.Garden.onChange((nextState) => {
      gardenState = nextState;
      refreshCompletionButtons(nextState);
    });

    wireNav();
    initVisuals();
    initAudioUnlock();
    window.Gyro && window.Gyro.start();

    fetch("kjv.json")
      .then((response) => response.json())
      .then((bible) => {
        window.Reader && window.Reader.init(bible, markChapterFinished);
        refreshCompletionButtons(gardenState);
      })
      .catch(() => {
        const header = qs("reader-header");
        if (header) header.textContent = "Unable to load KJV text.";
      });

    if (window.Study) {
      window.Study.init(openVerse, markStudyRead)
        .then(() => refreshCompletionButtons(gardenState))
        .catch(() => {
          const root = qs("study-content");
          if (root) root.textContent = "Unable to load study.";
        });
    }

    requestAnimationFrame(animate);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }

  window.RitualApp = { setScreen };
})();
