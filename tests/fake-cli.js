"use strict";

// Puts a made-up `appstorereject` command on a temporary PATH. It follows the
// CLI's documented agent contract, records what it was sent, and opens no
// connection. FAKE_MODE changes how it behaves.
const fs = require("fs");
const os = require("os");
const path = require("path");

const SESSION = "5f0c6a52-7f0e-4c0b-9d53-0f6b1f3f2a11";
const FAKE_KEY = "asr_" + "0123456789abcdef".repeat(2);

const PROGRAM = `#!${process.execPath}
"use strict";
const fs = require("fs");
const mode = process.env.FAKE_MODE || "";
const args = process.argv.slice(2);
const say = (v, code = 0) => { process.stdout.write(typeof v === "string" ? v : JSON.stringify(v) + "\\n"); process.exit(code); };
if (args.includes("--help")) {
  if (mode === "old") say("Usage: appstorereject [options] [command]\\n\\nCommands:\\n  login\\n  search <query>\\n  report  complete  start\\n");
  const ops = mode === "partial" ? "batch, detail" : mode === "no-evaluate" ? "start, graph, checks, batch, detail, complete, report" : "start, evaluate, batch, detail, complete, report";
  say("Usage: appstorereject agent [options] [operation]\\n\\nRun one operation for a coding agent, with JSON on stdin and stdout: " + ops + "\\n");
}
const input = JSON.parse(fs.readFileSync(0, "utf8"));
const op = args[1];
// The real CLI keeps the latest evaluation's count itself. FAKE_UNKNOWN sets the
// count the next evaluation returns.
const LATEST = process.env.FAKE_LOG + ".unknown";
const unknown = Number(process.env.FAKE_UNKNOWN || (mode === "unsettled" ? 2 : 0));
fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ args, input }) + "\\n");
if (mode.startsWith("fail:")) {
  process.stderr.write("server said ${FAKE_KEY}\\n");
  say({ error: { code: mode.slice(5), message: "secret detail ${FAKE_KEY}" } }, 1);
}
if (mode === "crash") { process.stderr.write("${FAKE_KEY}"); say("boom ${FAKE_KEY}", 1); }
if (mode === "leak") say({ received: true, sessionId: "${SESSION}", scansRemaining: 1, appsRegistered: 1, note: "${FAKE_KEY}" });
if (mode === "empty") say({});
if (mode === "not-json") say("all good");
if (op === "complete") {
  const refuse = (code) => say({ error: { code, message: "refused" } }, 1);
  if (!Number.isInteger(input.expectedUnknown) || "unknown" in input) refuse("invalid_input");
  const latest = fs.existsSync(LATEST) ? Number(fs.readFileSync(LATEST, "utf8")) : input.expectedUnknown;
  if (latest !== input.expectedUnknown) refuse("coverage_changed");
  if (latest > 0 && input.allowPartial !== true) refuse("evaluation_incomplete");
}
if (op === "evaluate") fs.writeFileSync(LATEST, String(unknown));
// A whole reply for this operation, given by the test.
if (process.env.FAKE_REPLY) say(process.env.FAKE_REPLY);
const finding = (checkId, risk, slug) => ({ checkId, guideline: "5.1.1", risk, slug });
const replies = {
  start: () => ({ sessionId: "${SESSION}", scansRemaining: 4, appsRegistered: 1 }),
  evaluate: () => ({
    version: 1,
    findings: mode === "clean" || mode === "nothing" ? [] : [finding("low_one", "LOW", null), finding("missing_purpose_strings", "HIGH", "guide-a")],
    evaluated: mode === "nothing" ? 0 : 5,
    unknown,
  }),
  batch: () => ({ data: (input.slugs || input.codes).filter((x) => x !== "gone").map((x) => ({ slug: input.slugs ? x : "guide-a", guidelineCode: input.codes ? x : "5.1.1", title: "T\\u202e", resolutionSteps: "1. Fix it", prevention: "Check" })) }),
  detail: () => ({ data: { slug: input.slug, title: "T" } }),
  complete: () => ({ received: mode !== "not-received" }),
  report: () => (mode === "reviewer" ? { received: true, recorded: false, reason: "reviewer_test_account" } : { received: true }),
};
say(replies[op]());
`;

function fakeCli(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "asr-fake-cli-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "appstorereject"), PROGRAM, { mode: 0o755 });
  const log = path.join(dir, "log.jsonl");
  return {
    dir,
    env: (mode = "") => ({ PATH: `${dir}:/usr/bin:/bin`, HOME: dir, TMPDIR: os.tmpdir(), FAKE_LOG: log, FAKE_MODE: mode }),
    calls: () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n").map(JSON.parse) : []),
  };
}

module.exports = { fakeCli, SESSION, FAKE_KEY };
