// The theme switch: words at the foot of the page that say which theme is on.
// From automatic it goes to the opposite of what the reader sees, then to the
// other theme, and back to automatic, so that the first press always changes
// something. Load it in <head> without "defer", so a saved choice applies before
// the page is drawn. Without scripts the page follows the device and shows no switch.
{
  const KEY = "blyg-look";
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
    const foot = document.querySelector(".foot");
    if (!foot) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "theme";
    const show = () => {
      button.innerHTML = `Theme: <span>${current()}</span>`;
      button.title = `Press for ${next()}`;
    };
    button.addEventListener("click", () => {
      const look = next();
      apply(look);
      save(look);
      show();
    });
    show();
    foot.append(button);
    device.addEventListener("change", show);
    // Another open page of the blyg changed the theme.
    addEventListener("storage", (event) => { if (event.key === KEY) { apply(event.newValue); show(); } });
  });
}
