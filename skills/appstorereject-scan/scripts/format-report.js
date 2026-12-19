#!/usr/bin/env node
"use strict";

// Turns the saved output of `asr-client.js send scan-evaluate` into the local
// report: a findings table with guide links, and the optional scan-complete
// body. It re-checks the result against the exact response shape and stops
// on anything else; there is no fallback and no server text to show.
//
//   format-report.js --result-file <file> --scan-token <t> --bundle-id <id>
//                    --platform <ios|android> --framework <framework>
//
// Exit codes: 0 success, 2 usage error or a result that is not usable.

const fs = require("fs");
const path = require("path");
const client = require(path.join(__dirname, "asr-client.js"));

const SITE = "https://appstorereject.com";
const RISK_ORDER = { HIGH: 0, MED: 1, LOW: 2 };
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
  let st;
  try {
    st = fs.lstatSync(file);
  } catch {
    throw new client.UsageError("--result-file does not exist");
  }
  if (!st.isFile() || st.size > 1024 * 1024) throw new client.UsageError("--result-file must be a file under 1 MB");
  let saved;
  try {
    saved = JSON.parse(fs.readFileSync(file, "utf8"));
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
  process.stdout.write(JSON.stringify(main(process.argv.slice(2)), null, 1) + "\n");
} catch (e) {
  const message = e instanceof client.UsageError ? e.message : "unexpected error";
  process.stderr.write(`format-report: ${message}\n`);
  process.exitCode = 2;
}
