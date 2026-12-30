import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { locateClaude, pathFromRegistry } from "../src/obsidian/claude.js";

const HOME = "C:\\Users\\ana";
const env = { PATH: "C:\\Windows;C:\\Tools", APPDATA: `${HOME}\\AppData\\Roaming`, LOCALAPPDATA: `${HOME}\\AppData\\Local` };

/** A Windows computer with only these files. */
function computer(...files) {
  return {
    existsSync: (file) => files.includes(file),
    readdirSync(folder) {
      const names = files.filter((file) => file.startsWith(`${folder}\\`)).map((file) => file.slice(folder.length + 1).split("\\")[0]);
      if (!names.length) throw new Error("ENOENT");
      return [...new Set(names)];
    },
  };
}
const found = (files, more) => locateClaude({ env, home: HOME, isWindows: true, fs: computer(...files), path: path.win32, ...more });

test("Claude Code is found wherever Windows may have it", () => {
  for (const file of [
    "C:\\Tools\\claude.exe",
    "C:\\Tools\\claude.cmd",
    `${HOME}\\.local\\bin\\claude.exe`,
    `${env.APPDATA}\\npm\\claude.cmd`,
    `${env.LOCALAPPDATA}\\Microsoft\\WinGet\\Links\\claude.exe`,
    `${env.LOCALAPPDATA}\\Microsoft\\WinGet\\Packages\\Anthropic.ClaudeCode_Microsoft.Winget.Source_8wekyb3d8bbwe\\claude.exe`,
    `${HOME}\\.vscode\\extensions\\anthropic.claude-code-2.1.112-win32-x64\\resources\\native-binary\\claude.exe`,
    `${env.APPDATA}\\Claude\\claude-code\\2.1.308\\claude.exe`,
    `${env.LOCALAPPDATA}\\Packages\\Claude_pzs8sxrjxfjjc\\LocalCache\\Roaming\\Claude\\claude-code\\2.1.308\\claude.exe`,
  ]) assert.equal(found([file]).file, file);
  // The program itself comes before the script that npm puts beside it, and the newest copy before the others.
  const node = "C:\\Program Files\\nodejs";
  assert.equal(found([`${node}\\claude`, `${node}\\claude.cmd`], { env: { ...env, PATH: `C:\\Windows;${node}\\` } }).file, `${node}\\claude.cmd`);
  const npm = "C:\\Tools\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe";
  assert.equal(found(["C:\\Tools\\claude.cmd", npm]).file, npm);
  const copy = (version) => `${env.APPDATA}\\Claude\\claude-code\\${version}\\claude.exe`;
  assert.equal(found([copy("2.1.9"), copy("2.1.308")]).file, copy("2.1.308"));
});

test("a PATH that Obsidian doesn't know yet, and no Claude Code at all", () => {
  const answer = "\r\nHKEY_CURRENT_USER\\Environment\r\n    Path    REG_EXPAND_SZ    %USERPROFILE%\\bin;D:\\node\r\n\r\n";
  const fresh = pathFromRegistry(answer, { UserProfile: HOME });
  assert.equal(fresh, `${HOME}\\bin;D:\\node`);
  assert.equal(found(["D:\\node\\claude.cmd"], { fresh }).file, "D:\\node\\claude.cmd");
  assert.equal(pathFromRegistry("", {}), "");
  const none = found([]);
  assert.equal(none.file, null);
  assert.deepEqual(none.looked, ["PATH", `${HOME}\\.local\\bin`, `${env.APPDATA}\\npm`, "WinGet", "VS Code", "the Claude app"]);
});
