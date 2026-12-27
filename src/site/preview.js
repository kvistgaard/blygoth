// What a link to another post of the blyg leads to, shown when a reader points
// at it or reaches it with the keyboard. Touching a link simply follows it.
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
