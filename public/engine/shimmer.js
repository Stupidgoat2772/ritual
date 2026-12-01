let words = [];
let lastTick = 0;

function shouldSkip(node) {
  const parent = node.parentElement;
  if (!parent) return true;
  return Boolean(parent.closest(".shimmer-word, .no-shimmer, script, style, noscript"));
}

function wrapTextNode(node) {
  if (!node.nodeValue || !node.nodeValue.trim() || shouldSkip(node)) return;
  const fragment = document.createDocumentFragment();
  node.nodeValue.split(/(\s+)/).forEach(part => {
    if (!part) return;
    if (/^\s+$/.test(part)) { fragment.appendChild(document.createTextNode(part)); return; }
    const span = document.createElement("span");
    span.className = "shimmer-word";
    span.style.setProperty("--dur", (4 + Math.random() * 5).toFixed(2) + "s");
    span.style.setProperty("--delay", (-Math.random() * 5).toFixed(2) + "s");
    span.textContent = part;
    fragment.appendChild(span);
    words.push(span);
  });
  node.parentNode.replaceChild(fragment, node);
}

export function shimmerize(container, intensity) {
  if (!container) return;
  const textNodes = [];
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      return node.nodeValue.trim() && !shouldSkip(node)
        ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    }
  });
  while (walker.nextNode()) textNodes.push(walker.currentNode);
  textNodes.forEach(wrapTextNode);
  if (typeof intensity === "number") tick(performance.now(), intensity);
}

export function setShimmerIntensity(container, intensity) {
  shimmerize(container, intensity);
}

function tick(time, intensity) {
  const level = Math.max(0, Math.min(1, Number(intensity) || 0));
  const now = Number(time) || performance.now();
  if (now - lastTick < 90) return;
  lastTick = now;
  words = words.filter(w => w.isConnected);
  if (!words.length) return;
  const power = (0.2 + level * 0.8).toFixed(3);
  const target = Math.round(words.length * level * 0.28);
  const chosen = new Set();
  while (chosen.size < target && chosen.size < words.length) {
    chosen.add(words[Math.floor(Math.random() * words.length)]);
  }
  words.forEach(word => {
    const active = chosen.has(word);
    word.classList.toggle("glow", active);
    word.style.setProperty("--shimmer-power", active ? power : "0");
  });
}
