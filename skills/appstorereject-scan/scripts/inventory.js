#!/usr/bin/env node
"use strict";

// The scan's questions are the reviewed, factual yes/no questions in
// ../references/inventory.json. They ship with this skill; the API never sends
// questions or rules. This script lists them and builds the evaluate request.
//
//   questions --platform <ios|android>
//       Prints the questions to answer for one platform.
//   build --platform <p> --framework <f> --scan-token <t> --answers-file <file>
//         [--out <work folder>/evaluate.json]
//       Checks the answers (every question for the platform, and only those,
//       each yes, no, or unknown) and prints the /api/scans/evaluate body, or
//       writes it to a new file in a folder made by `asr-client.js workdir`.
//
// Exit codes: 0 success, 2 usage or validation error.

const path = require("path");
const client = require(path.join(__dirname, "asr-client.js"));

const MAX_ANSWERS_BYTES = 256 * 1024;

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      if (i + 1 >= argv.length) throw new client.UsageError(`${a} needs a value`);
      out[a.slice(2)] = argv[++i];
    } else {
      out._.push(a);
    }
  }
  return out;
}

function readAnswers(file) {
  const raw = client.readRegularFile(file, MAX_ANSWERS_BYTES, "--answers-file");
  try {
    return JSON.parse(raw);
  } catch {
    throw new client.UsageError("--answers-file is not valid JSON");
  }
}

function main(argv) {
  const args = parseArgs(argv);
  const [cmd] = args._;
  const inventory = client.loadInventory();

  if (cmd === "questions") {
    if (args.out !== undefined) throw new client.UsageError("--out works only with build");
    const questions = client.questionsFor(inventory, args.platform)
      .map(({ id, question }) => ({ id, question }));
    return { platform: args.platform, answers: client.FACT_VALUES, count: questions.length, questions };
  }

  if (cmd === "build") {
    if (!client.FRAMEWORKS.includes(args.framework)) {
      throw new client.UsageError(`--framework must be one of: ${client.FRAMEWORKS.join(", ")}`);
    }
    if (typeof args["scan-token"] !== "string" || !client.RX.scanToken.test(args["scan-token"])) {
      throw new client.UsageError("--scan-token has an unexpected format");
    }
    if (!args["answers-file"]) throw new client.UsageError("build needs --answers-file");
    if (args.out !== undefined) client.checkWorkFile(args.out);
    const facts = client.checkFacts(readAnswers(args["answers-file"]), inventory, args.platform);
    return {
      version: 1,
      scanToken: args["scan-token"],
      platform: args.platform,
      framework: args.framework,
      facts,
    };
  }

  throw new client.UsageError("usage: inventory.js questions --platform <ios|android> | build --platform <p> --framework <f> --scan-token <t> --answers-file <file>");
}

try {
  const args = parseArgs(process.argv.slice(2));
  const result = JSON.stringify(main(process.argv.slice(2))) + "\n";
  if (args.out !== undefined && args._[0] === "build") {
    process.stdout.write(JSON.stringify({ savedTo: client.writeWorkFile(args.out, result) }) + "\n");
  } else {
    process.stdout.write(result);
  }
} catch (e) {
  const message = e instanceof client.UsageError ? e.message : "unexpected error";
  process.stderr.write(`inventory: ${message}\n`);
  process.exitCode = 2;
}
