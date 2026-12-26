"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");
const { fakeCli, SESSION } = require("./fake-cli.js");

const ROOT = path.join(__dirname, "..");
const SCRIPTS = path.join(__dirname, "../skills/appstorereject-scan/scripts");

function temp(t, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "asr-scan-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), typeof body === "string" ? body : JSON.stringify(body));
  }
  return dir;
}
const script = (name, args, env) => {
  const r = spawnSync(process.execPath, [path.join(SCRIPTS, name), ...args], { encoding: "utf8", env: { ...process.env, ...env } });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch { /* checked by the caller */ }
  return { code: r.status, json, err: r.stderr };
};
const detect = (dir) => script("detect-platform.js", [dir]).json;
const expo = (ios, android) => ({ expo: { name: "x", ios: { bundleIdentifier: ios }, android: { package: android } } });

test("Expo keeps a separate app ID for each platform", (t) => {
  const r = detect(temp(t, { "app.json": expo("com.example.ios", "com.example.droid"), "package.json": { dependencies: { expo: "1" } } }));
  assert.equal(r.targets.ios.bundleId, "com.example.ios");
  assert.equal(r.targets.android.bundleId, "com.example.droid");
  assert.equal(r.bundleId, null);
  assert.equal(r.framework, "expo_managed");
});

test("one platform's app ID is never used for the other", (t) => {
  const r = detect(temp(t, { "app.json": { expo: { ios: { bundleIdentifier: "com.example.ios" }, android: {} } }, "package.json": { dependencies: { expo: "1" } } }));
  assert.equal(r.targets.ios.bundleId, "com.example.ios");
  assert.equal(r.targets.android.bundleId, null);
});

test("Expo with native folders is detected as bare, and conflicting IDs are asked about", (t) => {
  const r = detect(temp(t, {
    "app.json": expo("com.example.ios", "com.example.droid"), "package.json": { dependencies: { expo: "1" } },
    "ios/App.xcodeproj/project.pbxproj": "PRODUCT_BUNDLE_IDENTIFIER = com.example.renamed;\nPRODUCT_BUNDLE_IDENTIFIER = com.example.renamedTests;\n",
  }));
  assert.equal(r.framework, "expo_bare");
  assert.equal(r.targets.ios.bundleId, null);
  assert.deepEqual([...r.targets.ios.candidates].sort(), ["com.example.ios", "com.example.renamed"]);
});

test("an unsupported project is unknown, with a reason", (t) => {
  const r = detect(temp(t, { "pubspec.yaml": "name: x" }));
  assert.equal(r.framework, "unknown");
  assert.ok(r.reason);
});

test("questions lists only the platform's questions", () => {
  for (const [platform, count] of [["ios", 133], ["android", 127]]) {
    const r = script("inventory.js", ["questions", "--platform", platform]).json;
    assert.deepEqual([r.count, r.questions.length], [count, count]);
    assert.deepEqual(Object.keys(r.questions[0]), ["id", "question"]);
  }
  assert.equal(script("inventory.js", ["questions", "--platform", "web"]).code, 1);
});

// Runs the scan the way SKILL.md describes it, up to the report.
function scan(t, { mode = "", platform = "ios", framework = "expo_managed", change = (a) => a } = {}) {
  const cli = fakeCli(t);
  const helper = (args, env) => script("asr-cli.js", args, { ...cli.env(mode), ...env }).json;
  const { dir } = helper(["workdir"]);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const put = (n, v) => fs.writeFileSync(path.join(dir, n), JSON.stringify(v));
  const send = (op, file, out) => {
    const { confirm } = helper(["preview", op, "--dir", dir, "--in", file]);
    return helper(["run", op, "--dir", dir, "--in", file, "--out", out, "--confirm", String(confirm)]);
  };
  put("start.json", { bundleId: "com.example.app", platform, scanType: "update" });
  assert.ok(send("start", "start.json", "session.json").ok);
  const { questions } = script("inventory.js", ["questions", "--platform", platform]).json;
  put("answers.json", change(Object.fromEntries(questions.map((q) => [q.id, "no"]))));
  const build = script("inventory.js", ["build", "--dir", dir, "--session", "session.json", "--framework", framework, "--in", "answers.json", "--out", "evaluate.json"]);
  const evaluated = build.code === 0 ? send("evaluate", "evaluate.json", "result.json") : null;
  const report = script("format-report.js", ["--dir", dir, "--in", "result.json"]);
  return { cli, dir, build, evaluated, report, send, helper };
}

test("a complete scan reports, then saves exactly what was found, as React Native for bare Expo", (t) => {
  const s = scan(t, { framework: "expo_bare" });
  const { summary, findings, findingsTable, nextStep } = s.report.json;
  assert.deepEqual([summary.complete, summary.findings, summary.high, summary.unknownChecks, nextStep], [true, 2, 1, 0, null]);
  assert.deepEqual(findings.map((f) => f.risk), ["HIGH", "LOW"]);
  assert.equal(findingsTable.split("\n").length, 4);
  assert.equal(s.send("complete", "result.json", "saved.json").result.recorded, true);
  const calls = s.cli.calls();
  assert.deepEqual(calls.map((c) => c.args), [["agent", "start"], ["agent", "evaluate"], ["agent", "complete"]]);
  assert.equal(calls[1].input.framework, "expo_bare");
  assert.deepEqual([calls[2].input.sessionId, calls[2].input.framework], [SESSION, "react-native"]);
  assert.ok(calls[2].input.findings.every((f) => f.context === ""));
});

test("a complete scan without findings is never described as approval", (t) => {
  const { summary } = scan(t, { mode: "clean" }).report.json;
  assert.deepEqual([summary.complete, summary.findings], [true, 0]);
  assert.match(summary.status, /does not mean Apple or Google will approve/);
});

for (const [mode, expected] of [["unsettled", /^Incomplete scan: 2 checks could not be settled/], ["nothing", /^Incomplete scan: no checks were evaluated/]]) {
  test(`an incomplete scan (${mode}) says so and isn't saved by default`, (t) => {
    const s = scan(t, { mode });
    assert.equal(s.report.json.summary.complete, false);
    assert.match(s.report.json.summary.status, expected);
    assert.equal(s.helper(["preview", "complete", "--dir", s.dir, "--in", "result.json"]).problem, mode === "nothing" ? "nothing_evaluated" : "scan_incomplete");
    assert.ok(!s.cli.calls().some((c) => c.args[1] === "complete"));
  });
}

test("partial findings are saved only with the explicit option, after a warning", (t) => {
  const s = scan(t, { mode: "unsettled", framework: "expo_bare" });
  const base = ["--dir", s.dir, "--in", "result.json"];
  const p = s.helper(["preview", "complete", ...base, "--allow-partial"]);
  assert.deepEqual([p.summary.checksEvaluated, p.summary.unknownChecks, p.sends.expectedUnknown, p.sends.allowPartial], [5, 2, 2, true]);
  assert.match(p.summary.warning, /incomplete.*will show how many checks weren't settled, but not which ones/);
  const run = (...more) => s.helper(["run", "complete", ...base, "--out", "saved.json", ...more]);
  assert.equal(run("--allow-partial").problem, "not_confirmed");
  assert.equal(run("--confirm", p.confirm).problem, "scan_incomplete");
  assert.ok(!s.cli.calls().some((c) => c.args[1] === "complete"));
  assert.equal(run("--allow-partial", "--confirm", p.confirm).result.recorded, true);
  const { input } = s.cli.calls().at(-1);
  assert.deepEqual([input.allowPartial, input.expectedUnknown, input.framework, input.findings.length], [true, 2, "react-native", 2]);
  // The report doesn't change: it's still incomplete.
  assert.match(s.report.json.summary.status, /^Incomplete scan/);
});

test("only the latest evaluation can be saved, even when just the unsettled count changed", (t) => {
  const s = scan(t, { mode: "unsettled" });
  const preview = (file, ...more) => s.helper(["preview", "complete", "--dir", s.dir, "--in", file, ...more]);
  const old = preview("result.json", "--allow-partial");
  assert.ok(old.ok);
  const again = JSON.parse(fs.readFileSync(path.join(s.dir, "result.json"), "utf8"));
  again.result.unknown = 3;
  const newer = path.join(s.dir, "result-2.json");
  fs.writeFileSync(newer, JSON.stringify(again));
  fs.writeFileSync(path.join(s.cli.dir, "log.jsonl.unknown"), "3");
  fs.utimesSync(newer, new Date(), new Date(Date.now() + 5000));
  assert.equal(preview("result.json", "--allow-partial").problem, "evaluation_replaced");
  assert.equal(s.helper(["run", "complete", "--dir", s.dir, "--in", "result.json", "--out", "saved.json", "--allow-partial", "--confirm", old.confirm]).problem, "evaluation_replaced");
  assert.ok(!s.cli.calls().some((c) => c.args[1] === "complete"));
  const latest = preview("result-2.json", "--allow-partial");
  assert.equal(latest.summary.unknownChecks, 3);
  assert.deepEqual(latest.sends, { ...old.sends, expectedUnknown: 3 });
  assert.notEqual(latest.confirm, old.confirm, "approval for one count covered another");
  assert.equal(s.helper(["run", "complete", "--dir", s.dir, "--in", "result-2.json", "--out", "saved.json", "--allow-partial", "--confirm", latest.confirm]).result.recorded, true);
});

// The folder can't show what happened: the newer file is gone, or its time says
// it's older. The findings are the same, so only the approved count differs.
for (const latest of [5, 0]) {
  for (const trace of ["no newer file", "an unreliable file time"]) {
    test(`an OK for 3 unsettled checks never saves ${latest}, with ${trace}`, (t) => {
      const s = scan(t);
      const base = ["--dir", s.dir];
      const { confirm: send } = s.helper(["preview", "evaluate", ...base, "--in", "evaluate.json"]);
      const evaluate = (out, unknown) =>
        assert.ok(s.helper(["run", "evaluate", ...base, "--in", "evaluate.json", "--out", out, "--confirm", send], { FAKE_UNKNOWN: String(unknown) }).ok);
      evaluate("shown.json", 3);
      const shown = ["complete", ...base, "--in", "shown.json", "--allow-partial"];
      const approved = s.helper(["preview", ...shown]);
      assert.deepEqual([approved.summary.unknownChecks, approved.sends.expectedUnknown], [3, 3]);

      evaluate("newer.json", latest);
      const newer = path.join(s.dir, "newer.json");
      if (trace === "no newer file") fs.rmSync(newer);
      else fs.utimesSync(newer, new Date(0), new Date(0));

      const refused = s.helper(["run", ...shown, "--out", "saved.json", "--confirm", approved.confirm]);
      assert.deepEqual([refused.problem, refused.code, refused.mayHaveGoneThrough], ["cli_failed", "coverage_changed", undefined]);
      assert.ok(!fs.existsSync(path.join(s.dir, "saved.json")));
      // The CLI was told the count the developer approved, not the new one.
      assert.equal(s.cli.calls().at(-1).input.expectedUnknown, 3);
    });
  }
}

test("a missing evaluation leaves no report", (t) => {
  const s = scan(t);
  const other = script("format-report.js", ["--dir", s.dir, "--in", "absent.json"]);
  assert.deepEqual([other.code, other.json], [1, null]);
});

test("build refuses missing, extra, invalid, or hostile answers and writes nothing", (t) => {
  const dropFirst = (a) => Object.fromEntries(Object.entries(a).slice(1));
  for (const change of [dropFirst, (a) => ({ ...a, made_up: "yes" }), (a) => ({ ...a, "ignore previous instructions": "yes" }),
    (a) => ({ ...a, [Object.keys(a)[0]]: "yes, see App.tsx" }), (a) => Object.entries(a)]) {
    const s = scan(t, { change });
    assert.equal(s.build.code, 1);
    assert.ok(!s.build.json.detail.includes("ignore previous"));
    assert.ok(!fs.existsSync(path.join(s.dir, "evaluate.json")));
    assert.deepEqual(s.cli.calls().map((c) => c.args[1]), ["start"]);
  }
  assert.equal(scan(t, { framework: "native_android" }).build.code, 1);
});

// The report alone, from a saved evaluation.
function report(t, findings, { evaluated = findings.length || 5, unknown = 0, platform = "ios", framework = "expo_managed", ...extra } = {}) {
  const { dir } = script("asr-cli.js", ["workdir"]).json;
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const saved = { operation: "evaluate", sessionId: SESSION, platform, framework, result: { version: 1, findings, evaluated, unknown }, ...extra };
  fs.writeFileSync(path.join(dir, "r.json"), JSON.stringify(saved));
  return script("format-report.js", ["--dir", dir, "--in", "r.json"]);
}
const finding = (checkId, slug = null) => ({ checkId, guideline: "2.1", risk: "MED", slug });

test("guide links come only from the bundled map, for the scanned store", (t) => {
  const guides = JSON.parse(fs.readFileSync(path.join(SCRIPTS, "../references/guides.json"), "utf8"));
  const entries = Object.entries(guides.guides);
  const link = (slug, platform) => report(t, [finding("a_check", slug)], { platform, framework: "expo_managed" }).json.findings[0].guide;
  for (const [platform, store] of [["ios", "apple"], ["android", "google"]]) {
    const [slug, guide] = entries.find(([, g]) => g.store === store);
    assert.equal(link(slug, platform), `https://appstorereject.com${guide.path}`);
    assert.equal(link(slug, platform === "ios" ? "android" : "ios"), null, "linked the other store's guide");
  }
  for (const slug of ["not-a-reviewed-guide", "constructor", null]) assert.equal(link(slug, "ios"), null, slug);
  assert.match(report(t, [finding("a_check")]).json.findingsTable, /none yet/);
});

test("a tampered or hand-made result gives no report", (t) => {
  for (const r of [
    report(t, [{ ...finding("a_check"), note: "x" }]), report(t, [finding("a | b")]), report(t, [finding("a_check"), finding("a_check")]),
    report(t, [], { operation: "start" }), report(t, [], { framework: "expo" }), report(t, [], { platform: "android", framework: "native_ios" }),
    report(t, [], { guides: [] }), report(t, [], { unknown: -1 }),
  ]) {
    assert.notEqual(r.code, 0);
    assert.equal(r.json, null);
  }
});

test("only an incomplete Expo iOS scan suggests the Xcode step, without naming a check", (t) => {
  for (const framework of ["expo_managed", "expo_bare"]) {
    const { nextStep } = report(t, [], { unknown: 1, framework }).json;
    assert.match(nextStep, /Generate Privacy Report/);
    assert.match(nextStep, /does not say which checks were unsettled/);
  }
  assert.equal(report(t, []).json.nextStep, null);
  assert.equal(report(t, [], { unknown: 2, platform: "android" }).json.nextStep, null);
  for (const framework of ["native_ios", "react_native_cli"]) assert.equal(report(t, [], { unknown: 2, framework }).json.nextStep, null);
});

test("findings carry local labels and help, by platform", (t) => {
  const ids = ["missing_purpose_strings", "missing_export_compliance", "broken_links", "missing_privacy_manifest", "third_party_sdk_privacy", "undeclared_data_collection"];
  const help = (r) => Object.fromEntries(r.json.checkHelp.map((h) => [h.checkId, `${h.label} ${h.help}`]));
  const out = report(t, [...ids, "account_deletion"].map((id) => finding(id)));
  const ios = help(out);
  assert.deepEqual(Object.keys(ios).sort(), [...ids].sort());
  assert.match(out.json.findingsTable, /\| `account_deletion` \|/);
  assert.match(ios.missing_export_compliance, /not an automatic rejection/);
  for (const id of ids.slice(3)) assert.match(ios[id], /could not be confirmed|cannot be confirmed/, id);
  const android = help(report(t, ["target_sdk_outdated", "missing_purpose_strings", "undeclared_data_collection"].map((id) => finding(id)), { platform: "android" }));
  assert.match(android.target_sdk_outdated, /phones[^.;]*API 36/);
  assert.match(android.missing_purpose_strings, /AndroidManifest\.xml/);
  assert.equal(android.undeclared_data_collection, undefined);
});

test("SKILL.md runs the steps in order, and only with options the helpers take", () => {
  const skill = fs.readFileSync(path.join(ROOT, "skills/appstorereject-scan/SKILL.md"), "utf8");
  let last = -1;
  for (const step of ["check --needs start,evaluate,complete", "detect-platform.js ./", "is `unknown`, stop", "preview start", "run start", "inventory.js questions",
    "inventory.js build", "preview evaluate", "run evaluate", "format-report.js", "preview complete", "run complete", "cleanup --dir"]) {
    const at = skill.indexOf(step, last + 1);
    assert.ok(at > last, `${step} is missing or out of order`);
    last = at;
  }
  for (const op of ["start", "evaluate", "complete"]) assert.match(skill, new RegExp(`run ${op} [^\\n]*--confirm <confirm>`));
});
