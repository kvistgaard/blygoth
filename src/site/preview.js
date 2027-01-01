// What a link to another post of the blyg leads to, shown when a reader points
// at it or reaches it with the keyboard. Touching a link simply follows it.
// A note shown in another one leads to its own page from anywhere within it.
{
  const LINK = "a[data-preview]";
  const ID = "preview";
  const EDGE = 8;
  let link = null;
  let box = null;
  let leaving = 0;

  function hide() {
    clearTimeout(leaving);
    box?.remove();
    link?.removeAttribute("aria-describedby");
    link = box = null;
  }
  // Time to move onto the preview, to select or enlarge its words.
  const hideSoon = () => { clearTimeout(leaving); leaving = setTimeout(hide, 200); };

  function line(name, text) {
    const element = document.createElement("span");
    element.className = name;
    element.textContent = text;
    return element;
  }

  /** `x` tells which line is meant when a link goes over two. */
  function show(target, x, y) {
    clearTimeout(leaving);
    if (link === target) return;
    hide();
    link = target;
    box = document.createElement("div");
    box.id = ID;
    box.className = "preview";
    box.setAttribute("role", "tooltip");
    box.append(line("preview-words", target.dataset.preview), line("preview-about", [target.dataset.about, target.dataset.when].filter(Boolean).join(", ")));
    target.closest(".blyg").append(box);
    target.setAttribute("aria-describedby", ID);

    const lines = [...target.getClientRects()];
    const at = lines.find((r) => y >= r.top && y <= r.bottom && x >= r.left && x <= r.right) ?? lines[0];
    const { width, height } = box.getBoundingClientRect();
    const left = Math.max(EDGE, Math.min(at.left, document.documentElement.clientWidth - width - EDGE));
    const below = at.bottom + EDGE + height <= innerHeight || at.top < height + EDGE;
    box.style.left = `${left + scrollX}px`;
    box.style.top = `${(below ? at.bottom + EDGE : at.top - height - EDGE) + scrollY}px`;
  }

  const isMouse = (event) => event.pointerType !== "touch";
  document.addEventListener("pointerover", (event) => {
    if (!isMouse(event)) return;
    const target = event.target.closest?.(LINK);
    if (target) show(target, event.clientX, event.clientY);
    else if (box?.contains(event.target)) clearTimeout(leaving);
  });
  document.addEventListener("pointerout", (event) => {
    if (box && isMouse(event) && (link.contains(event.target) || box.contains(event.target))) hideSoon();
  });
  document.addEventListener("focusin", (event) => {
    if (event.target.matches(LINK) && event.target.matches(":focus-visible")) show(event.target);
  });
  document.addEventListener("focusout", hide);
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") hide(); });
}
{
  const NOTE = ".shown-note";
  /** The link to the note, from a place in it that does nothing else. */
  function linkFrom(target) {
    if (target.closest("a, button, summary, audio, video")) return null;
    return target.closest(NOTE)?.querySelector(":scope > .provenance > .to-note") ?? null;
  }
  for (const note of document.querySelectorAll(NOTE)) if (note.querySelector(":scope > .provenance > .to-note")) note.classList.add("leads");

  // Who selects words of the note, or tries to between two lines, wants to stay.
  const isSelecting = () => String(getSelection()).trim() !== "";
  let wasSelecting = false;
  let from = { x: 0, y: 0 };
  document.addEventListener("pointerdown", ({ clientX: x, clientY: y }) => {
    wasSelecting = isSelecting();
    from = { x, y };
  });
  document.addEventListener("click", (event) => {
    const link = linkFrom(event.target);
    if (!link || event.defaultPrevented || event.detail > 1 || wasSelecting || isSelecting()) return;
    if (event.detail && Math.hypot(event.clientX - from.x, event.clientY - from.y) > 5) return;
    // With the same keys as for a link, it opens beside this page.
    if (event.ctrlKey || event.metaKey || event.shiftKey) window.open(link.href, "_blank", "noopener");
    else location.assign(link.href);
  });
  document.addEventListener("auxclick", (event) => {
    const link = event.button === 1 && linkFrom(event.target);
    if (link) window.open(link.href, "_blank", "noopener");
  });
}
