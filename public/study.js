(function (global) {
  "use strict";

  var onVerseClick = null;
  var onStudyDone = null;

  function byId(id) {
    return document.getElementById(id);
  }

  function init(verseCallback, doneCallback) {
    onVerseClick = typeof verseCallback === "function" ? verseCallback : null;
    onStudyDone = typeof doneCallback === "function" ? doneCallback : null;

    return fetch("studies/flesh_and_spirit.json")
      .then(function (response) {
        if (!response.ok) throw new Error("Unable to load study");
        return response.json();
      })
      .then(render)
      .catch(renderError);
  }

  function render(study) {
    var root = byId("study-content");
    if (!root) return;

    root.innerHTML = "";

    if (study.title) {
      var title = document.createElement("h1");
      title.className = "study-title";
      title.textContent = study.title;
      root.appendChild(title);
    }

    (study.sections || []).forEach(function (section) {
      root.appendChild(renderSection(section));
    });

    if (study.synthesis && study.synthesis.length) {
      root.appendChild(renderSynthesis(study.synthesis));
    }

    if (onStudyDone) {
      root.appendChild(renderDoneButton());
    }

    if (global.Shimmer) global.Shimmer.apply(root);
  }

  function renderSection(section) {
    var article = document.createElement("section");
    var heading = document.createElement("h3");
    var refs = document.createElement("div");
    var text = document.createElement("p");

    article.className = "study-section";
    heading.textContent = section.heading || "";
    refs.className = "study-ref-list no-shimmer";
    text.className = "study-text";
    text.textContent = section.text || "";

    (section.verses || []).forEach(function (ref) {
      refs.appendChild(renderRef(ref));
    });

    article.appendChild(heading);
    article.appendChild(refs);
    article.appendChild(text);
    return article;
  }

  function renderRef(ref) {
    var button = document.createElement("button");
    button.type = "button";
    button.className = "study-verse-ref";
    button.textContent = ref;
    button.addEventListener("click", function () {
      if (onVerseClick) onVerseClick(ref);
    });
    return button;
  }

  function renderSynthesis(lines) {
    var section = document.createElement("section");
    var heading = document.createElement("h3");
    var list = document.createElement("ul");

    section.className = "study-synthesis";
    heading.textContent = "Synthesis";

    lines.forEach(function (line) {
      var item = document.createElement("li");
      item.textContent = line;
      list.appendChild(item);
    });

    section.appendChild(heading);
    section.appendChild(list);
    return section;
  }

  function renderDoneButton() {
    var bar = document.createElement("div");
    var button = document.createElement("button");

    bar.id = "study-complete-bar";
    bar.className = "no-shimmer";
    button.type = "button";
    button.textContent = "Done";
    button.addEventListener("click", function () {
      button.classList.add("done");
      if (onStudyDone) onStudyDone();
    });

    bar.appendChild(button);
    return bar;
  }

  function renderError(error) {
    var root = byId("study-content");
    if (!root) return;

    root.innerHTML = "";
    var message = document.createElement("p");
    message.className = "study-text";
    message.textContent = error.message || "Unable to load study.";
    root.appendChild(message);
  }

  global.Study = {
    init: init,
  };
})(window);
