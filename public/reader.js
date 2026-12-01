(function (global) {
  "use strict";

  var bible = null;
  var books = [];
  var currentBook = "";
  var currentChapter = "";
  var onChapterDone = null;
  var bound = false;
  var selecting = false;
  var selectionStart = null;
  var selectionEnd = null;
  var movedSelection = false;

  function byId(id) {
    return document.getElementById(id);
  }

  function sortedChapterKeys(book) {
    return Object.keys(bible[book] || {}).sort(function (a, b) {
      return Number(a) - Number(b);
    });
  }

  function sortedVerseKeys(verses) {
    return Object.keys(verses || {}).sort(function (a, b) {
      return Number(a) - Number(b);
    });
  }

  function getDefaultLocation() {
    var book = bible && bible.John ? "John" : books[0];
    var chapters = book ? sortedChapterKeys(book) : [];
    return {
      book: book,
      chapter: chapters.indexOf("1") >= 0 ? "1" : chapters[0],
    };
  }

  function bind() {
    if (bound) return;
    bound = true;

    var randomButton = byId("btn-random");
    var nextButton = byId("btn-next");
    var verseList = byId("verse-list");

    if (randomButton) randomButton.addEventListener("click", randomChapter);
    if (nextButton) nextButton.addEventListener("click", nextChapter);
    if (verseList) {
      verseList.addEventListener("pointerdown", handlePointerDown);
      verseList.addEventListener("pointermove", handlePointerMove);
    }
    global.addEventListener("pointerup", handlePointerUp);
  }

  function init(kjv, doneCallback) {
    bible = kjv || {};
    books = Object.keys(bible);
    onChapterDone = typeof doneCallback === "function" ? doneCallback : null;
    bind();

    var start = getDefaultLocation();
    if (start.book && start.chapter) navigateTo(start.book, start.chapter);
  }

  function navigateTo(book, chapter) {
    var normalizedChapter = String(chapter || "1");
    if (!bible || !bible[book] || !bible[book][normalizedChapter]) return false;

    currentBook = book;
    currentChapter = normalizedChapter;
    clearSelection();
    render();
    return true;
  }

  function randomChapter() {
    if (!books.length) return false;

    var book = books[Math.floor(Math.random() * books.length)];
    var chapters = sortedChapterKeys(book);
    return navigateTo(book, chapters[Math.floor(Math.random() * chapters.length)]);
  }

  function nextChapter() {
    if (!currentBook || !currentChapter) return false;

    var previous = {
      book: currentBook,
      chapter: currentChapter,
    };
    var bookIndex = books.indexOf(currentBook);
    var chapters = sortedChapterKeys(currentBook);
    var chapterIndex = chapters.indexOf(currentChapter);
    var nextBook = currentBook;
    var nextChapterKey = chapters[chapterIndex + 1];

    if (!nextChapterKey) {
      nextBook = books[(bookIndex + 1) % books.length];
      nextChapterKey = sortedChapterKeys(nextBook)[0];
    }

    var didNavigate = navigateTo(nextBook, nextChapterKey);
    if (didNavigate && onChapterDone) onChapterDone(previous.book, previous.chapter);
    return didNavigate;
  }

  function render() {
    var header = byId("reader-header");
    var verseList = byId("verse-list");
    if (!header || !verseList) return;

    var verses = bible[currentBook][currentChapter];
    var fragment = document.createDocumentFragment();

    header.textContent = currentBook + " " + currentChapter;
    sortedVerseKeys(verses).forEach(function (verseNumber) {
      var row = document.createElement("article");
      var number = document.createElement("span");
      var body = document.createElement("span");

      row.className = "verse-row";
      row.dataset.verse = verseNumber;
      number.className = "verse-num";
      number.textContent = verseNumber;
      body.className = "verse-body";
      body.textContent = verses[verseNumber];

      row.appendChild(number);
      row.appendChild(body);
      fragment.appendChild(row);
    });

    verseList.innerHTML = "";
    verseList.appendChild(fragment);
    if (global.Shimmer) global.Shimmer.apply(verseList);
  }

  function handlePointerDown(event) {
    var row = event.target.closest(".verse-row");
    var verseList = byId("verse-list");
    if (!row || !verseList || !verseList.contains(row)) return;

    selecting = true;
    movedSelection = false;
    selectionStart = Number(row.dataset.verse);
    selectionEnd = selectionStart;
    highlightSelection();
  }

  function handlePointerMove(event) {
    if (!selecting) return;

    var target = document.elementFromPoint(event.clientX, event.clientY);
    var row = target && target.closest(".verse-row");
    var verseList = byId("verse-list");
    if (!row || !verseList || !verseList.contains(row)) return;

    var verse = Number(row.dataset.verse);
    if (verse !== selectionEnd) {
      selectionEnd = verse;
      movedSelection = true;
      highlightSelection();
    }
  }

  function handlePointerUp() {
    if (!selecting) return;

    var start = selectionStart;
    var end = selectionEnd;
    selecting = false;

    if (start == null || end == null) return;
    copyRange(Math.min(start, end), Math.max(start, end));

    setTimeout(clearSelection, movedSelection ? 900 : 450);
  }

  function highlightSelection() {
    var verseList = byId("verse-list");
    if (!verseList) return;

    var low = Math.min(selectionStart, selectionEnd);
    var high = Math.max(selectionStart, selectionEnd);

    verseList.querySelectorAll(".verse-row").forEach(function (row) {
      var verse = Number(row.dataset.verse);
      var selected = verse >= low && verse <= high;
      row.classList.toggle("selected", selected);
      row.classList.toggle("sel-first", selected && verse === low);
      row.classList.toggle("sel-last", selected && verse === high);
    });
  }

  function clearSelection() {
    var verseList = byId("verse-list");
    selecting = false;
    selectionStart = null;
    selectionEnd = null;
    movedSelection = false;
    if (!verseList) return;

    verseList.querySelectorAll(".verse-row").forEach(function (row) {
      row.classList.remove("selected", "sel-first", "sel-last");
    });
  }

  function copyRange(low, high) {
    var verses = bible[currentBook][currentChapter];
    var text = [];
    var i;

    for (i = low; i <= high; i += 1) {
      if (verses[String(i)]) text.push(verses[String(i)]);
    }

    var ref = low === high
      ? currentBook + " " + currentChapter + ":" + low
      : currentBook + " " + currentChapter + ":" + low + "-" + high;

    copyText(text.join(" ") + " - " + ref).then(function () {
      showToast("Copied " + ref);
    });
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(function () {
        fallbackCopy(text);
      });
    }

    fallbackCopy(text);
    return Promise.resolve();
  }

  function fallbackCopy(text) {
    var area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.left = "-9999px";
    document.body.appendChild(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }

  function showToast(message) {
    var toast = byId("toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "toast";
      toast.className = "toast";
      document.body.appendChild(toast);
    }

    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(showToast.timeout);
    showToast.timeout = setTimeout(function () {
      toast.classList.remove("show");
    }, 1300);
  }

  global.Reader = {
    init: init,
    navigateTo: navigateTo,
    randomChapter: randomChapter,
    nextChapter: nextChapter,
  };
})(window);
