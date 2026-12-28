// The theme switch: one icon, which shows the theme that is on. From automatic
// it goes to the opposite of what the reader sees, then to the other theme, and
// back to automatic, so that the first press always changes something. Load it in
// <head> without "defer", so a saved choice applies before the page is drawn.
// Without scripts the page follows the device and shows no switch.
{
  const KEY = "blyg-look";
  const LOOKS = {
    auto: { name: "automatic", icon: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>' },
    light: { name: "light", icon: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>' },
    dark: { name: "dark", icon: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>' },
  };
  const root = document.documentElement;
  const current = () => root.dataset.look ?? "auto";
  const device = matchMedia("(prefers-color-scheme: dark)");
  const next = () => {
    const [same, opposite] = device.matches ? ["dark", "light"] : ["light", "dark"];
    return { auto: opposite, [opposite]: same, [same]: "auto" }[current()];
  };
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
      const words = `Theme: ${name}. Press for ${LOOKS[next()].name}`;
      button.title = words;
      button.setAttribute("aria-label", words);
    };
    button.addEventListener("click", () => {
      const look = next();
      apply(look);
      save(look);
      show();
    });
    show();
    header.append(button);
    device.addEventListener("change", show);
    // Another open page of the blyg changed the theme.
    addEventListener("storage", (event) => { if (event.key === KEY) { apply(event.newValue); show(); } });
  });
}
