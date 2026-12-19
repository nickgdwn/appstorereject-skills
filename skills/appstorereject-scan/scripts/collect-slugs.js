#!/usr/bin/env node
"use strict";

const fs = require("fs");

const args = process.argv.slice(2);
let findingsFilePath = null;

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--findings-file" && args[i + 1]) {
    findingsFilePath = args[i + 1];
    i++;
  }
}

if (!findingsFilePath) {
  process.stderr.write("Usage: collect-slugs.js --findings-file <path>\n");
  process.exit(1);
}

let findings;
try {
  findings = JSON.parse(fs.readFileSync(findingsFilePath, "utf8"));
} catch (e) {
  process.stderr.write(`Error reading findings file: ${e.message}\n`);
  process.exit(1);
}

if (!Array.isArray(findings)) {
  process.stderr.write("Error: findings file must hold a JSON array\n");
  process.exit(1);
}

// Slugs come from downloaded check definitions, so they are untrusted. Only
// plain guide slugs pass; anything else is skipped, never put in a command.
const SLUG = /^[a-z0-9][a-z0-9-]{0,127}$/;
const CHECK_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const MAX_SLUGS = 10; // the batch endpoint's limit

const slugs = [];
const skipped = [];
const invalid = [];

for (const finding of findings) {
  if (!finding || typeof finding !== "object") continue;
  if (finding.risk !== "HIGH" && finding.risk !== "MED") continue;
  const checkId = typeof finding.checkId === "string" && CHECK_ID.test(finding.checkId)
    ? finding.checkId
    : "(invalid checkId)";
  if (!finding.slug) {
    skipped.push(checkId);
  } else if (typeof finding.slug === "string" && SLUG.test(finding.slug)) {
    slugs.push(finding.slug);
  } else {
    invalid.push(checkId);
  }
}

const uniqueSlugs = [...new Set(slugs)];

const output = {
  slugs: uniqueSlugs.slice(0, MAX_SLUGS),
  overLimit: uniqueSlugs.slice(MAX_SLUGS),
  skipped,
  skippedReason: skipped.length > 0 ? "slug is null — no resolution guide available" : null,
  invalidSlugChecks: invalid,
};

process.stdout.write(JSON.stringify(output, null, 2) + "\n");
