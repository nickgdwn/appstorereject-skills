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
const guideMap = require(path.join(__dirname, "lib/guide-map.js"));

const RISK_ORDER = { HIGH: 0, MED: 1, LOW: 2 };
// scan-complete has one level field, named confidence. It carries the
// check's risk level, not how certain the finding is; previews say so.
const CONFIDENCE = { HIGH: "high", MED: "medium", LOW: "low" };
const STORE = { ios: "apple", android: "google" };

// Local display text for some checks, by platform. Nothing here comes from the
// API, and a check without an entry is shown by its ID alone.
const BROKEN_LINKS = {
  label: "Links: development, insecure or placeholder addresses",
  help: "Open every link in a release build. Replace localhost, private IP, .local, .test and staging hosts, " +
    "plain http:// addresses, reserved example domains (example.com, example.org, example.net, .example) " +
    "and .invalid domains. The scan read the project; it did not open any link.",
};
const CHECK_HELP = {
  ios: {
    missing_purpose_strings: {
      label: "Purpose strings: vague, generic or missing",
      help: "Each protected resource the app uses (camera, photos, location, microphone and so on) needs a purpose " +
        "string that says what the app does with it, ideally with an example. The scan only asks whether each string " +
        "is there, so read the wording of the ones you have too. Config plugins such as expo-camera add generic " +
        "default text: set your own and check the built Info.plist.",
    },
    missing_export_compliance: {
      label: "Export compliance: declaration not found (verify)",
      help: "This is not an automatic rejection. Without ITSAppUsesNonExemptEncryption, App Store Connect asks the " +
        "export compliance questions for each build. Verify what encryption the app and its libraries use, then " +
        "declare it accurately in Info.plist or expo.ios.config.usesNonExemptEncryption.",
    },
    broken_links: BROKEN_LINKS,
    missing_privacy_manifest: {
      label: "Privacy manifest: required-reason API entries not confirmed",
      help: "Required-reason API entries could not be confirmed in a privacy manifest or the Expo config. Content " +
        "generated or merged at build time (Expo prebuild, CocoaPods, SDK manifests) cannot be confirmed from " +
        "project files, so check the privacy report of an Xcode archive before changing anything.",
    },
    third_party_sdk_privacy: {
      label: "Privacy manifest: SDK declarations not confirmed",
      help: "The app lists an SDK that uses required-reason APIs, and matching entries could not be confirmed. SDKs " +
        "ship their own manifests, merged at build time, which project files do not show: check the privacy " +
        "report of an Xcode archive and update old SDKs.",
    },
    undeclared_data_collection: {
      label: "Privacy manifest: collected data types not confirmed",
      help: "The app appears to collect data, and collected data types could not be confirmed in a privacy manifest. " +
        "Entries generated or merged at build time (Expo prebuild, SDK manifests) cannot be confirmed from project " +
        "files: check the Xcode privacy report and the App Privacy answers in App Store Connect.",
    },
  },
  android: {
    missing_purpose_strings: {
      label: "Permission declaration not found",
      help: "The app appears to use a protected feature whose permission was not found in AndroidManifest.xml. " +
        "Libraries can merge permissions in at build time, so check the merged manifest of a release build " +
        "before adding one.",
    },
    broken_links: BROKEN_LINKS,
    target_sdk_outdated: {
      label: "Target API level may be below Google Play's requirement",
      help: "Since 31 August 2026, new apps and updates for standard phones and tablets must target API 36 or " +
        "higher; Wear OS and Android Automotive OS must target 35 or higher; Android TV and Android XR must " +
        "target 34 or higher. Expo SDK 54 and newer default to 36. On an older Expo SDK, upgrade it and the " +
        "affected packages to compatible versions instead of only raising the number, then test. Check Google " +
        "Play's current requirement before submitting.",
    },
  },
};

function helpFor(platform, checkId) {
  return Object.prototype.hasOwnProperty.call(CHECK_HELP[platform], checkId) ? CHECK_HELP[platform][checkId] : null;
}

// What the counts allow us to say. An unsettled check is never a pass.
function scanStatus(findings, evaluated, unknown) {
  if (unknown > 0) {
    return `Incomplete scan: ${unknown} ${unknown === 1 ? "check" : "checks"} could not be settled, so the project ` +
      "is not cleared of those risks. Findings cover only the settled checks.";
  }
  if (evaluated === 0) {
    return "Incomplete scan: no checks were evaluated, so this scan says nothing about the project's risks.";
  }
  return `${findings === 0 ? "No findings" : `Findings: ${findings}`}, from ${evaluated} evaluated ` +
    `${evaluated === 1 ? "check" : "checks"}. This does not mean Apple or Google will approve the app.`;
}

// A fixed next step for an incomplete scan of an Expo iOS project. The result
// gives only a count, so this names no check and claims no cause: it points to
// one local step that shows what a project scan cannot read.
const EXPO_IOS_UNSETTLED_NEXT_STEP =
  "Next step you can take on your machine: in an Expo app, some of what the built iOS app ships, such as its " +
  "privacy manifest, can be generated during the build. To see the privacy manifest the built app ships, " +
  "archive it in Xcode (Product > Archive), then in the Organizer right-click the archive and choose " +
  "Generate Privacy Report. This scan does not say which checks were unsettled, so this step may not settle them.";

function nextStepFor(platform, framework, unknown) {
  if (unknown > 0 && platform === "ios" && (framework === "expo_managed" || framework === "expo_bare")) {
    return EXPO_IOS_UNSETTLED_NEXT_STEP;
  }
  return null;
}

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

// The bundled map of reviewed guides (references/guides.json). A finding links
// to its guide's canonical page only when the slug is in the map and the guide
// is on this platform's store; otherwise it shows "none yet". The guideline
// code is never used as the section, and there is no fallback link.
function loadGuides() {
  try {
    return guideMap.loadGuideMap();
  } catch {
    throw new client.UsageError("the bundled guide map is damaged; reinstall the skill. There is no report");
  }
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

  const guides = loadGuides();
  const result = readResult(args["result-file"]);
  const sorted = result.findings
    .map((f, i) => ({ ...f, i }))
    .sort((a, b) => RISK_ORDER[a.risk] - RISK_ORDER[b.risk] || a.i - b.i);

  const findings = sorted.map((f, n) => ({
    n: n + 1,
    guideline: f.guideline,
    risk: f.risk,
    checkId: f.checkId,
    guide: guideMap.guideUrl(guides, platform, f.slug),
  }));

  const checkCell = (checkId) => {
    const known = helpFor(platform, checkId);
    return known ? `${known.label} (\`${checkId}\`)` : `\`${checkId}\``;
  };
  const checkHelp = findings
    .map((f) => ({ checkId: f.checkId, ...helpFor(platform, f.checkId) }))
    .filter((h) => h.label);

  const findingsTable = [
    "| # | Guideline | Risk | Check | Guide |",
    "|---|-----------|------|-------|-------|",
    ...findings.map((f) => `| ${f.n} | ${f.guideline} | ${f.risk} | ${checkCell(f.checkId)} | ${f.guide ? `[guide](${f.guide})` : "none yet"} |`),
  ].join("\n");

  return {
    summary: {
      findings: findings.length,
      high: findings.filter((f) => f.risk === "HIGH").length,
      checksEvaluated: result.evaluated,
      unknownChecks: result.unknown,
      complete: result.unknown === 0 && result.evaluated > 0,
      status: scanStatus(findings.length, result.evaluated, result.unknown),
    },
    // A fixed local hint, or null: shown as is after the counts.
    nextStep: nextStepFor(platform, args.framework, result.unknown),
    findingsTable,
    checkHelp,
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
