// Writing a note. The Write workflow in the repository saves it, so the key of
// this page still need not write files. And the key is not enough: the author
// approves each note with a passkey, and the workflow checks that (see
// src/publish/approval.js). What is typed stays in this browser until the note
// is saved.
import { LABELS, copiesOf } from "./count.js";
import { challengeOf, noteSource } from "./note.js";

const $ = (id) => document.getElementById(id);
/** GitHub takes 65,535 characters for all that a workflow is started with. */
const LONGEST = 60_000;
const NETWORKS = Object.keys(LABELS);

/** Date and time here, as the name of a file. */
function nameFor(now) {
  const two = (number) => String(number).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
}

const base64url = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** Makes a passkey for this site and returns its public half. The other half never leaves the phone's password manager. */
async function makePasskey() {
  const { response } = await navigator.credentials.create({ publicKey: {
    challenge: crypto.getRandomValues(new Uint8Array(32)), // nothing is proved here
    rp: { name: "blygoth", id: location.hostname },
    user: { id: crypto.getRandomValues(new Uint8Array(16)), name: `Notes for ${location.hostname}`, displayName: `Notes for ${location.hostname}` },
    pubKeyCredParams: [{ type: "public-key", alg: -7 }],
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  } });
  return base64url(response.getPublicKey());
}

async function approve(note) {
  const { response } = await navigator.credentials.get({ publicKey: {
    challenge: await challengeOf(note), rpId: location.hostname, userVerification: "required",
  } });
  return JSON.stringify({ data: base64url(response.authenticatorData), client: base64url(response.clientDataJSON), signature: base64url(response.signature) });
}

export function createWriter({ repository, github, startWorkflow, outcomeOf, make, button, link, fail, hasKey, tries: most }) {
  const NOTE = `blygoth-note:${repository}`;
  // `sending` is the note on its way, as it was approved; `told` how the last one ended.
  const read = () => ({ text: "", networks: [], sending: null, told: null, ...JSON.parse(localStorage.getItem(NOTE) ?? "{}") });
  const change = (values) => {
    localStorage.setItem(NOTE, JSON.stringify({ ...read(), ...values }));
    show();
  };
  let settings = null;
  /** The networks with an account. */
  let offered = NETWORKS;

  const rows = new Map(NETWORKS.map((network) => {
    const box = make("input");
    box.type = "checkbox";
    box.addEventListener("change", () => change({ networks: NETWORKS.filter((name) => rows.get(name).box.checked) }));
    const count = make("span", "small");
    return [network, { box, count, row: make("li", null, make("label", null, box, LABELS[network]), count) }];
  }));
  $("networks").append(...[...rows.values()].map(({ row }) => row));

  function show() {
    const { text, networks, sending } = read();
    if ($("text").value !== text) $("text").value = text;
    // Once it is saved, the next one can be written.
    $("text").readOnly = Boolean(sending && !sending.isSaved);
    for (const element of $("note").querySelectorAll("button, input")) element.disabled = Boolean(sending) || (element.tagName === "BUTTON" && !text.trim());
    const counts = text.trim() && settings ? new Map(copiesOf(noteSource({ text, networks: NETWORKS }), settings, () => null).map(({ label, says }) => [label, says])) : new Map();
    $("networks").parentElement.hidden = !offered.length;
    for (const [network, { box, count, row }] of rows) {
      row.hidden = !offered.includes(network);
      box.checked = networks.includes(network);
      count.textContent = counts.get(LABELS[network]) ?? "";
    }
    showState();
  }

  /** Above the page, because one may read on while the note is on its way. */
  function showState() {
    const { sending, told } = read();
    $("sent").replaceChildren();
    if (sending) $("sent").append(sending.isSaved ? "Your note is saved and goes online. This takes a few minutes." : "Saving your note. This takes about half a minute.");
    else if (told) $("sent").append(told.words, " ", ...(told.run ? [link(`https://github.com/${repository}/actions/runs/${told.run}`, "See why"), " "] : []), button("OK", () => change({ told: null })));
  }

  /** The run of Publish that the Write workflow started. */
  async function publishRun(run) {
    const { created_at: since } = await github(`actions/runs/${run}`);
    const { workflow_runs: [found] } = await github(`actions/workflows/publish.yml/runs?event=workflow_dispatch&per_page=1&created=${encodeURIComponent(`>=${since}`)}`);
    return found?.id;
  }

  async function carryOut(sending) {
    const { name, text, networks, state, approval } = sending;
    let { run, isSaved } = sending;
    if (!isSaved) {
      if (!run) {
        run = await startWorkflow("write", { name, text, networks: networks.join(" "), state, approval });
        change({ sending: { ...sending, run } });
      }
      if (await outcomeOf(run) !== "success") return { told: { words: "Your note was not saved. It is still here.", run } };
      if (state === "draft") return { text: "", told: { words: "Your note is saved as a draft." } };
      change({ text: "", sending: { ...sending, run, isSaved: true } });
    }
    let publishing = await publishRun(run);
    for (let tries = 0; publishing; tries++) {
      const conclusion = await outcomeOf(publishing);
      if (conclusion === "success") return { told: { words: "Your note is online." } };
      // Only one run can wait on GitHub: a newer one, such as the regular check, takes its place.
      if (conclusion !== "cancelled" || tries === most) return { told: { words: "Your note is saved, but publishing had a problem.", run: publishing } };
      publishing = await startWorkflow("publish", {});
    }
    return { told: { words: "Your note is saved. It should be online in a few minutes." } };
  }

  /** In one tab only. Without a connection, the note waits until the page is opened again. */
  const send = () => navigator.locks.request(`${NOTE}:work`, async () => {
    const note = read();
    if (!note.sending || !hasKey()) return;
    try {
      change({ ...await carryOut(note.sending), sending: null });
    } catch (error) {
      if (error.status === 401 || !error.status) return fail(error);
      change({ sending: null, told: { words: read().sending?.isSaved ? "Your note is saved, but it is not known whether it is online." : {
        403: "The key may not start workflows, so your note was not sent. On GitHub, set its permission Actions to “Read and write”.",
        404: `${repository} has no workflow “write.yml” yet, so your note was not sent.`,
      }[error.status] ?? `Your note was not sent: ${error.message}.` } });
    }
  });

  async function start(state) {
    const { text, networks, sending } = read();
    if (!text.trim() || sending) return;
    if (text.length > LONGEST) return change({ told: { words: "This is too long to send from here. Please write it on GitHub or in Obsidian." } });
    const note = { name: nameFor(new Date()), text, networks: networks.filter((network) => offered.includes(network)), state };
    let approval;
    try {
      approval = await approve(note);
    } catch (error) {
      return change({ told: { words: error.name === "NotAllowedError" ? "Nothing was sent, because you did not approve it, or this device has no passkey for it." : `Nothing was sent: ${error.message}` } });
    }
    change({ told: null, sending: { ...note, approval } });
    send();
  }

  /** Publish says which ones; before its first run, all are shown. */
  async function readNetworks() {
    try {
      offered = (await github("contents/data/networks.json", { raw: true })).connected;
    } catch (error) {
      if (error.status !== 404) throw error;
    }
  }

  async function readSettings() {
    await readNetworks();
    settings = { ...await github("contents/settings.json", { raw: true }), origin: new URL("../", location.href).href };
    $("passkey").hidden = Boolean(settings.writing_key);
    $("note").hidden = !settings.writing_key;
    show();
  }

  $("make-passkey").addEventListener("click", async () => {
    $("passkey-problem").textContent = "";
    try {
      $("line").textContent = `"writing_key": "${await makePasskey()}",`;
      for (const step of ["line-step", "save-step", "done-step"]) $(step).hidden = false;
    } catch (error) {
      $("passkey-problem").textContent = error.name === "NotAllowedError" ? "No passkey was made. You can try again." : `No passkey was made: ${error.message}`;
    }
  });
  $("copy-line").addEventListener("click", async () => {
    await navigator.clipboard.writeText($("line").textContent);
    $("copy-line").textContent = "Copied";
  });
  $("passkey-saved").addEventListener("click", async () => {
    try {
      await readSettings();
      if (!settings.writing_key) $("passkey-problem").textContent = "The line is not in settings.json yet. Did you commit the change?";
    } catch (error) {
      if (error instanceof SyntaxError) $("passkey-problem").textContent = "settings.json cannot be read. Is the line right after the first {, with its comma at the end?";
      else fail(error);
    }
  });
  $("text").addEventListener("input", () => change({ text: $("text").value }));
  $("draft").addEventListener("click", () => start("draft"));
  $("note").addEventListener("submit", (event) => {
    event.preventDefault();
    start("publish");
  });
  addEventListener("storage", (event) => { if (event.key === NOTE) show(); });
  show();

  return {
    send,
    async open() {
      try {
        await readSettings();
        $("text").focus();
      } catch (error) {
        fail(error);
      }
    },
    forget() {
      localStorage.removeItem(NOTE);
      show();
    },
  };
}
