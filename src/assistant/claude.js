// Asking Claude through Claude Code, which can use the author's own plan. It
// gets no tools, no settings and an empty folder: it can only answer.
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const TIME_LIMIT = 5 * 60_000;
/** All that Claude Code gets to see of this computer's settings. */
const PASSED_ON = ["PATH", "SystemRoot", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "NODE_EXTRA_CA_CERTS"];

function run(command, parameters, { input, cwd, env, timeout }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, parameters, { cwd, env, timeout, stdio: ["pipe", "pipe", "pipe"] });
    const out = [];
    const problems = [];
    child.stdout.on("data", (part) => out.push(part));
    child.stderr.on("data", (part) => problems.push(part));
    child.on("error", reject);
    child.stdin.on("error", () => {}); // it stopped before reading; what it said tells why
    child.on("close", () => resolve({ out: Buffer.concat(out).toString("utf8"), problem: Buffer.concat(problems).toString("utf8") }));
    child.stdin.end(input);
  });
}

/** `ask({ system, prompt })` gives `{ text, model, cost }`, or throws when there was no answer. */
export function claude({ token, model = "opus", command = "claude", env = process.env }) {
  return async function ask({ system, prompt }) {
    const home = await mkdtemp(path.join(tmpdir(), "assistant-"));
    try {
      const { out, problem } = await run(command, [
        "-p", "--model", model, "--system-prompt", system, "--tools", "", "--strict-mcp-config", "--setting-sources", "",
        "--disable-slash-commands", "--no-session-persistence", "--output-format", "json",
      ], {
        input: prompt, cwd: home, timeout: TIME_LIMIT,
        env: {
          ...Object.fromEntries(PASSED_ON.filter((name) => env[name]).map((name) => [name, env[name]])),
          HOME: home, USERPROFILE: home, CLAUDE_CODE_OAUTH_TOKEN: token, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
        },
      });
      let answer;
      try {
        answer = JSON.parse(out);
      } catch {
        throw new Error(`Claude Code gave no answer: ${(problem || out).trim().slice(0, 300) || "it said nothing"}`);
      }
      if (answer.is_error || typeof answer.result !== "string") throw new Error(`Claude gave no answer: ${String(answer.result ?? answer.subtype).slice(0, 300)}`);
      // Claude Code may use a small model for chores; the one that wrote the most wrote the answer.
      const [used] = Object.entries(answer.modelUsage ?? {}).sort(([, a], [, b]) => (b.outputTokens ?? 0) - (a.outputTokens ?? 0))[0] ?? [];
      return { text: answer.result, model: used ?? null, cost: answer.total_cost_usd ?? null };
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  };
}
