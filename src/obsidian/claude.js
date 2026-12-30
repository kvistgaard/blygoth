// Where Claude Code is on the author's computer. An app such as Obsidian may
// have an older PATH than a terminal, and the desktop app and the editors bring
// copies of their own, which share the sign-in of the command.

const NPM = ["node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe"];

const byVersion = (one, two) => two.localeCompare(one, "en", { numeric: true });

/**
 * `{ file, looked }`: the program, or null, and the places where it was looked
 * for. `fresh` is the PATH as Windows has it now. `fs`, `path` and the rest
 * come from Node.
 */
export function locateClaude({ env, home, isWindows, fresh = "", fs, path }) {
  const { join, delimiter } = path;
  const inside = (folder, isWanted, ...rest) => {
    try {
      return fs.readdirSync(folder).filter((name) => isWanted.test(name)).sort(byVersion).map((name) => join(folder, name, ...rest));
    } catch {
      return [];
    }
  };
  const split = (list = "") => list.split(delimiter).map((folder) => folder.trim().replace(/^"(.*)"$/, "$1")).filter(Boolean);
  const { APPDATA, LOCALAPPDATA } = env;
  const looked = [];
  const look = (place, files) => {
    looked.push(place);
    return files.find((file) => fs.existsSync(file));
  };
  const names = isWindows ? [["claude.exe"], NPM, ["claude.cmd"]] : [["claude"]];
  const among = (folders) => folders.flatMap((folder) => names.map((name) => join(folder, ...name)));

  let file = look("PATH", among([...split(env.PATH ?? env.Path), ...split(fresh)]));
  file ??= look(join(home, ".local", "bin"), among([join(home, ".local", "bin")]));
  if (!isWindows) return { file: file ?? look("/opt/homebrew/bin, /usr/local/bin", among(["/opt/homebrew/bin", "/usr/local/bin"])) ?? null, looked };

  if (APPDATA) file ??= look(join(APPDATA, "npm"), among([join(APPDATA, "npm")]));
  if (LOCALAPPDATA) {
    file ??= look("WinGet", [
      ...among([join(LOCALAPPDATA, "Microsoft", "WinGet", "Links")]),
      ...inside(join(LOCALAPPDATA, "Microsoft", "WinGet", "Packages"), /^Anthropic\.ClaudeCode/i, "claude.exe"),
    ]);
  }
  file ??= look("VS Code", [".vscode", ".vscode-insiders", ".cursor", ".windsurf"].flatMap((editor) =>
    inside(join(home, editor, "extensions"), /^anthropic\.claude-code-/i, "resources", "native-binary", "claude.exe")));
  const homes = [
    ...[APPDATA, LOCALAPPDATA].filter(Boolean).map((folder) => join(folder, "Claude")),
    ...(LOCALAPPDATA ? inside(join(LOCALAPPDATA, "Packages"), /^(?:Anthropic)?\.?Claude_/i, "LocalCache", "Roaming", "Claude") : []),
  ];
  file ??= look("the Claude app", homes.flatMap((folder) => inside(join(folder, "claude-code"), /^\d/, "claude.exe")));
  return { file: file ?? null, looked };
}

/** The PATH in the answer of `reg query … /v Path`, with its %NAMES% filled in. */
export function pathFromRegistry(answer, env) {
  const value = /^\s*Path\s+REG_(?:EXPAND_)?SZ\s+(.*?)\s*$/im.exec(answer)?.[1] ?? "";
  const known = new Map(Object.entries(env).map(([name, words]) => [name.toLowerCase(), words]));
  return value.replace(/%([^%;]+)%/g, (whole, name) => known.get(name.toLowerCase()) ?? whole);
}
