#!/usr/bin/env node
"use strict";

// Turns the saved output of `asr-client.js send scan-evaluate` into the local
// report: a findings table with guide links, and the optional scan-complete
// body. It re-checks the result against the exact response shape and stops
// on anything else; there is no fallback and no server text to show.
//
//   format-report.js --result-file <file> --scan-token <t> --bundle-id <id>
//                    --platform <ios|android> --framework <framework>
//                    [--out <work folder>/report.json]
//
// With --out, the report is written to a new file in a folder made by
// `asr-client.js workdir` (never over an existing file or through a link).
//
// Exit codes: 0 success, 2 usage error or a result that is not usable.

const path = require("path");
const client = require(path.join(__dirname, "asr-client.js"));

const SITE = "https://appstorereject.com";
const RISK_ORDER = { HIGH: 0, MED: 1, LOW: 2 };
// scan-complete has one level field, named confidence. It carries the
// check's risk level, not how certain the finding is; previews say so.
const CONFIDENCE = { HIGH: "high", MED: "medium", LOW: "low" };
const STORE = { ios: "apple", android: "google" };

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--") || i + 1 >= argv.length) throw new client.UsageError(`unexpected argument ${a.slice(0, 40)}`);
    out[a.slice(2)] = argv[++i];
  }
  return out;
}

function readResult(file) {
  const raw = client.readRegularFile(file, 1024 * 1024, "--result-file");
  let saved;
  try {
    saved = JSON.parse(raw);
  } catch {
    throw new client.UsageError("--result-file is not the evaluate output");
  }
  if (!saved || saved.ok !== true || saved.endpoint !== "scan-evaluate") {
    throw new client.UsageError("the evaluation did not succeed; there is no report");
  }
  try {
    return client.validateEvaluateResponse(saved.result);
  } catch {
    throw new client.UsageError("the evaluation result is not in the expected shape; there is no report");
  }
}

// The site redirects any /rejections/<store>/<section>/<slug> to the guide's
// canonical address, so the slug alone is enough for a working link.
function guideUrl(platform, finding) {
  if (!finding.slug) return null;
  return `${SITE}/rejections/${STORE[platform]}/${encodeURIComponent(finding.guideline)}/${finding.slug}`;
}

function main(argv) {
  const args = parseArgs(argv);
  const platform = args.platform;
  if (!STORE[platform]) throw new client.UsageError("--platform must be ios or android");
  if (!client.FRAMEWORKS.includes(args.framework)) throw new client.UsageError("--framework is not a scan framework");
  if (!client.RX.scanToken.test(args["scan-token"] || "")) throw new client.UsageError("--scan-token has an unexpected format");
  if (!client.RX.bundleId.test(args["bundle-id"] || "")) throw new client.UsageError("--bundle-id has an unexpected format");
  if (!args["result-file"]) throw new client.UsageError("needs --result-file");
  if (args.out !== undefined) client.checkWorkFile(args.out);

  const result = readResult(args["result-file"]);
  const sorted = result.findings
    .map((f, i) => ({ ...f, i }))
    .sort((a, b) => RISK_ORDER[a.risk] - RISK_ORDER[b.risk] || a.i - b.i);

  const findings = sorted.map((f, n) => ({
    n: n + 1,
    guideline: f.guideline,
    risk: f.risk,
    checkId: f.checkId,
    guide: guideUrl(platform, f),
  }));

  const findingsTable = [
    "| # | Guideline | Risk | Check | Guide |",
    "|---|-----------|------|-------|-------|",
    ...findings.map((f) => `| ${f.n} | ${f.guideline} | ${f.risk} | \`${f.checkId}\` | ${f.guide ? `[guide](${f.guide})` : "none yet"} |`),
  ].join("\n");

  return {
    summary: {
      findings: findings.length,
      high: findings.filter((f) => f.risk === "HIGH").length,
      checksEvaluated: result.evaluated,
      unknownAnswers: result.unknown,
    },
    findingsTable,
    findings,
    // Optional: the body for `send scan-complete`, with no text the agent wrote.
    // Its confidence is each finding's risk level (HIGH -> high, MED -> medium,
    // LOW -> low), because that is the only level field the API takes.
    analyticsPayloadNote: "confidence carries each finding's risk level (HIGH -> high, MED -> medium, LOW -> low), not how certain the scan is; context is always empty.",
    analyticsPayload: {
      scanToken: args["scan-token"],
      bundleId: args["bundle-id"],
      platform,
      framework: args.framework,
      findings: sorted.map((f) => ({
        guidelineCode: f.guideline,
        confidence: CONFIDENCE[f.risk],
        checkId: f.checkId,
        context: "",
      })),
    },
  };
}

try {
  const argv = process.argv.slice(2);
  const report = JSON.stringify(main(argv), null, 1) + "\n";
  const at = argv.indexOf("--out");
  if (at !== -1) {
    const file = client.writeWorkFile(argv[at + 1], report);
    process.stdout.write(JSON.stringify({ savedTo: file }) + "\n");
  } else {
    process.stdout.write(report);
  }
} catch (e) {
  const message = e instanceof client.UsageError ? e.message : "unexpected error";
  process.stderr.write(`format-report: ${message}\n`);
  process.exitCode = 2;
}
