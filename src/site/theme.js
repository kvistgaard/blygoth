// The theme switch: one icon that goes through auto, light and dark. Load it in
// <head> without "defer", so a saved choice applies before the page is drawn.
// Without scripts the page follows the device and shows no switch.
{
  const KEY = "blyg-look";
  const LOOKS = {
    auto: { name: "automatic", icon: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>' },
    light: { name: "light", icon: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>' },
    dark: { name: "dark", icon: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>' },
  };
  const ORDER = Object.keys(LOOKS);
  const root = document.documentElement;
  const current = () => root.dataset.look ?? "auto";
  const apply = (look) => {
    if (look === "light" || look === "dark") root.dataset.look = look;
    else delete root.dataset.look;
  };
  // Storage can be switched off; the choice then lasts for one page.
  const saved = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  const save = (look) => {
    try {
      if (look === "auto") localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, look);
    } catch { /* nothing to do */ }
  };

  apply(saved());
  document.addEventListener("DOMContentLoaded", () => {
    const header = document.querySelector(".blyg-header");
    if (!header) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "theme";
    const show = () => {
      const { name, icon } = LOOKS[current()];
      button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>`;
      button.title = `Theme: ${name}`;
      button.setAttribute("aria-label", `Theme: ${name}. Change theme`);
    };
    button.addEventListener("click", () => {
      const next = ORDER[(ORDER.indexOf(current()) + 1) % ORDER.length];
      apply(next);
      save(next);
      show();
    });
    show();
    header.append(button);
    // Another open page of the blyg changed the theme.
    addEventListener("storage", (event) => { if (event.key === KEY) { apply(event.newValue); show(); } });
  });
}
