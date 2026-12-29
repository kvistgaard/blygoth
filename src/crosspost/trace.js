// How a copy is known again after an attempt whose answer was lost: by the
// link at its end, or, without one, by a short print of its text.
import { createHash } from "node:crypto";

const printOf = (text) => createHash("sha256").update(text.trim()).digest("hex").slice(0, 16);
const endsWithLink = (text, page) => text === page || text.endsWith(`\n${page}`);

/** What an attempt has to remember of the text that it sends. */
export const traceOf = (text, page) => (endsWithLink(text, page) ? {} : { says: printOf(text) });

export const isTraced = ({ says }, text, page) => (says ? printOf(text) === says : endsWithLink(text, page));
