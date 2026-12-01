/* version.js — fills the hover-reveal commit chip from /version.json. */
(function () {
  "use strict";
  fetch("/version.json", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((v) => {
      if (!v) return;
      const chip = document.getElementById("version-chip");
      if (!chip) return;
      chip.textContent = v.short;
      chip.title = `${v.sha}\nbuilt ${v.builtAt}`;
      chip.classList.remove("hidden"); // the markup starts it hidden
    })
    .catch(() => {});
})();
