"use strict";

// `get search` and `get rejections` print bounded summaries, even when an older
// API still sends whole database rows. Guide lookups are printed in full.
// No network: every request goes to a fake transport.
// Run with: node --test tests/*.test.js
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const SKILLS = ["appstorereject", "appstorereject-scan", "appstorereject-resolve"];
const clientFor = (skill) =>
  require(path.resolve(__dirname, "..", "skills", skill, "scripts/asr-client.js"));

const vector = () => Array.from({ length: 1536 }, (_, i) => Math.sin(i) / 7);

// A row as a legacy API sends it.
function legacyRow(n) {
  return {
    _id: `id${n}`,
    _creationTime: n,
    slug: `slug-${n}`,
    title: `Title ${n}`,
    guidelineCode: "5.1.1",
    guidelineSection: "5",
    ruleset: "app_review",
    store: "apple",
    difficultyLevel: "easy",
    riskLevel: "high",
    estimatedResolutionTime: "1-2 days",
    solutionCount: 2,
    description: "d".repeat(5000),
    embedding: vector(),
    titleEmbedding: vector(),
    searchableText: "s".repeat(5000),
    resolutionSteps: "r".repeat(5000),
    exampleEmailText: "e".repeat(5000),
    beforeAfterExamples: [{ before: "b".repeat(5000), after: "a" }],
    submittedBy: "user_secret",
    referenceImageStorageId: "storage_secret",
  };
}

const summary = (n) => ({
  slug: `slug-${n}`,
  title: `Title ${n}`,
  guidelineCode: "5.1.1",
  guidelineSection: "5",
  ruleset: "app_review",
  store: "apple",
  difficultyLevel: "easy",
  riskLevel: "high",
  estimatedResolutionTime: "1-2 days",
  solutionCount: 2,
  description: "d".repeat(400) + " […truncated]",
});

async function get(argv, body, { status = 200, skill = "appstorereject" } = {}) {
  let stdout = "";
  const paths = [];
  const code = await clientFor(skill).run(["get", ...argv], {
    home: fs.mkdtempSync(path.join(os.tmpdir(), "asr-home-")),
    stdin: { isTTY: false },
    stdout: { write: (s) => { stdout += s; } },
    stderr: { write: () => {} },
    transport: async (req) => {
      paths.push(req.path);
      return { status, text: JSON.stringify(body) };
    },
    backoffMs: 0,
  });
  return { code, paths, stdout, out: JSON.parse(stdout) };
}

for (const skill of SKILLS) {
  test(`${skill}: search prints summaries, not stored rows`, async () => {
    const r = await get(["search", "--param", "q=privacy"], { data: [legacyRow(1), legacyRow(2)] }, { skill });
    assert.equal(r.code, 0);
    assert.equal(r.out.untrusted, true);
    assert.deepEqual(r.out.data, { data: [summary(1), summary(2)] });
  });
}

test("a full page of huge legacy rows stays small and keeps its pagination", async () => {
  const data = Array.from({ length: 50 }, (_, i) => legacyRow(i));
  const r = await get(["rejections", "--param", "limit=50", "--param", "cursor=abc"],
    { data, isDone: false, continueCursor: "next-page" });
  assert.equal(r.code, 0);
  assert.deepEqual(r.paths, ["/api/rejections?limit=50&cursor=abc"]);
  assert.equal(r.out.data.isDone, false);
  assert.equal(r.out.data.continueCursor, "next-page");
  assert.deepEqual(r.out.data.data.map((row) => row.slug), data.map((row) => row.slug));
  assert.ok(r.stdout.length < 60000, `${r.stdout.length} bytes`);
  assert.doesNotMatch(r.stdout, /embedding|searchableText|_secret/);
});

test("rows are capped at the API's page size, and every text field is bounded", async () => {
  const long = "x".repeat(1000);
  const rows = Array.from({ length: 400 }, () => ({
    slug: long, title: long, guidelineCode: long, description: long,
    // Wrong types from a broken or hostile server are dropped.
    riskLevel: { nested: long }, solutionCount: long,
  }));
  const r = await get(["search", "--param", "q=x"], { data: [null, "row", ...rows] });
  assert.equal(r.out.data.data.length, 100);
  for (const row of r.out.data.data) {
    assert.deepEqual(Object.keys(row), ["slug", "title", "guidelineCode", "description"]);
    assert.ok(Object.values(row).every((v) => v.length <= 420));
  }
});

test("guide lookups are printed in full", async () => {
  const row = legacyRow(1);
  delete row.embedding;
  delete row.titleEmbedding;
  const batch = await get(["rejections-batch", "--param", "codes=5.1.1"], { data: [row] });
  assert.deepEqual(batch.out.data, { data: [row] });
  const detail = await get(["rejection-detail", "--param", "slug=slug-1"], { data: row });
  assert.deepEqual(detail.out.data, { data: row });
});

test("errors and replies without a list are shown as before", async () => {
  const error = await get(["search", "--param", "q=x"], { error: "Rate limit exceeded" }, { status: 429 });
  assert.equal(error.code, 3);
  assert.deepEqual(error.out.data, { error: "Rate limit exceeded" });
  const odd = await get(["rejections"], { notFound: true });
  assert.deepEqual(odd.out.data, { notFound: true });
});
