// What the assistant did, for the page of a run on GitHub and for a terminal.
const judged = ({ free, opinion }) => {
  if (!free.length) return "";
  const doubts = opinion.entries.filter(({ verdict, isThere }) => verdict !== "followed" || !isThere);
  const opinions = opinion.problem ? "There is no second opinion"
    : doubts.length ? `The second opinion has doubts about: ${doubts.map(({ line }) => `“${line}”`).join(", ")}` : "The second opinion has no doubts";
  return ` ${free.length} instruction${free.length === 1 ? " is" : "s are"} for you to judge. ${opinions}.`;
};
const brokenIn = (broken) => broken.map(({ rule, found }) => (found ? `${rule} (${found})` : rule)).join("; ");

export function reportLines({ written, refused, problems }) {
  return [
    ...written.map((entry) => ({ post: entry.post, ok: true, text: `A passage is ready to read, and the post is a draft. It keeps all ${entry.checked} rules that code can check.${judged(entry)} Record: assistant/log/${entry.record}.md` })),
    ...refused.map(({ post, record, broken, again }) => ({ post, ok: false, text: again
      ? `This request was refused before. Change it to try again. Record: assistant/log/${record}.md`
      : `Nothing was written, because the answers broke a rule twice: ${brokenIn(broken)}. Change the request to try again. Record: assistant/log/${record}.md` })),
    ...problems.map(({ post, message }) => ({ post, ok: false, text: `Nothing was written: ${message}` })),
  ];
}

export const assistantSummary = (result) =>
  `### Assistant\n\n${reportLines(result).map(({ post, text }) => `- **${post}**: ${text}`).join("\n")}\n\n`;
