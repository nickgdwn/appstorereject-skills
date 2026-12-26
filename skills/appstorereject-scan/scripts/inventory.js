#!/usr/bin/env node
"use strict";

// The scan's questions are the reviewed, factual yes/no questions in
// ../references/inventory.json. They ship with this skill; ASR never sends
// questions or rules. This script lists them and builds the evaluate input.
//
//   inventory.js questions --platform <ios|android>
//   inventory.js build --dir <d> --session session.json --framework <framework>
//                      --in answers.json --out evaluate.json
//
// `build` takes the platform and session ID from the file `asr-cli.js run start`
// saved. It needs every question for that platform, and only those, each
// answered yes, no, or unknown.
//
// Exit codes: 0 ok, 1 usage or unusable answers, 6 unsafe path.

const path = require("path");
const cli = require(path.join(__dirname, "asr-cli.js"));

const bad = (detail) => new cli.Failure(1, "invalid_input", detail);

const COMMANDS = {
  questions(argv) {
    const args = cli.parseArgs(argv, ["platform"]);
    const questions = cli.questionsFor(cli.loadInventory(), args.platform).map(({ id, question }) => ({ id, question }));
    return { platform: args.platform, answers: cli.ANSWERS, count: questions.length, questions };
  },
  build(argv) {
    const args = cli.parseArgs(argv, ["dir", "session", "framework", "in", "out"]);
    const dir = cli.workDir(args.dir);
    const out = cli.newFile(dir, args.out);
    const session = cli.readJson(dir, args.session, "--session");
    if (!cli.UUID.test(String(session.sessionId))) throw bad("--session must name the file `run start` saved");
    const inventory = cli.loadInventory();
    const facts = cli.checkFacts(cli.readJson(dir, args.in, "--in"), inventory, session.platform);
    cli.checkFramework(args.framework, session.platform);
    cli.writeJson(out, { sessionId: session.sessionId, framework: args.framework, facts });
    const count = (a) => Object.values(facts).filter((v) => v === a).length;
    return { platform: session.platform, yes: count("yes"), no: count("no"), unknown: count("unknown"), file: out };
  },
};

const [command, ...rest] = process.argv.slice(2);
try {
  if (!Object.hasOwn(COMMANDS, String(command))) throw bad("use questions or build");
  process.stdout.write(JSON.stringify({ ok: true, ...COMMANDS[command](rest) }, null, 1) + "\n");
} catch (e) {
  const known = e instanceof cli.Failure;
  process.stdout.write(JSON.stringify({
    ok: false,
    problem: known ? e.problem : "unexpected_error",
    detail: known ? e.message : `The helper stopped (${e.code || e.name}).`,
  }, null, 1) + "\n");
  process.exitCode = known ? e.exitCode : 1;
}
