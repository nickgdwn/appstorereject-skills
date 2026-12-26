#!/usr/bin/env node
"use strict";

// Turns the evaluation `asr-cli.js run evaluate` saved into the local report: a
// findings table with links to reviewed guides. It checks the result's exact
// shape again and stops on anything else. There's no fallback, and no text here
// comes from ASR.
//
//   format-report.js --dir <d> --in result.json
//
// Exit codes: 0 ok, 1 usage or an unusable result, 5 a result in an unexpected
// shape, 6 unsafe path.

const path = require("path");
const cli = require(path.join(__dirname, "asr-cli.js"));
const guideMap = require(path.join(__dirname, "lib/guide-map.js"));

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
        "string that says what the app does with it, ideally with an example. The scan asks about the wording of the " +
        "camera and microphone strings. For the others, it only asks whether the string is there, so read those too. Config plugins such as expo-camera add generic " +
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

// The bundled map of reviewed guides (references/guides.json). A finding links
// to its guide only when the slug is in the map and the guide is on this
// platform's store; otherwise it shows "none yet". No link is ever guessed.
function loadGuides() {
  try {
    return guideMap.loadGuideMap();
  } catch {
    throw new cli.Failure(1, "damaged_skill", "The bundled guide list is damaged. Reinstall the skill. There is no report.");
  }
}

function report(argv) {
  const args = cli.parseArgs(argv, ["dir", "in"]);
  const { platform, framework, result } = cli.checkSavedEvaluation(cli.readJson(cli.workDir(args.dir), args.in, "--in"));
  const guides = loadGuides();
  const findings = cli.sortFindings(result.findings).map((f, i) => ({
    n: i + 1,
    guideline: f.guideline,
    risk: f.risk,
    checkId: f.checkId,
    guide: guideMap.guideUrl(guides, platform, f.slug),
  }));
  const checkCell = (checkId) => {
    const known = helpFor(platform, checkId);
    return known ? `${known.label} (\`${checkId}\`)` : `\`${checkId}\``;
  };
  return {
    platform,
    framework,
    summary: {
      findings: findings.length,
      high: findings.filter((f) => f.risk === "HIGH").length,
      checksEvaluated: result.evaluated,
      unknownChecks: result.unknown,
      complete: cli.isComplete(result),
      status: scanStatus(findings.length, result.evaluated, result.unknown),
    },
    // A fixed local hint, or null: shown as is after the counts.
    nextStep: nextStepFor(platform, framework, result.unknown),
    findingsTable: [
      "| # | Guideline | Risk | Check | Guide |",
      "|---|-----------|------|-------|-------|",
      ...findings.map((f) => `| ${f.n} | ${f.guideline} | ${f.risk} | ${checkCell(f.checkId)} | ${f.guide ? `[guide](${f.guide})` : "none yet"} |`),
    ].join("\n"),
    checkHelp: findings.map((f) => ({ checkId: f.checkId, ...helpFor(platform, f.checkId) })).filter((h) => h.label),
    findings,
  };
}

try {
  process.stdout.write(JSON.stringify(report(process.argv.slice(2)), null, 1) + "\n");
} catch (e) {
  const known = e instanceof cli.Failure;
  process.stderr.write(`format-report: ${known ? e.message : "unexpected error"}\n`);
  process.exitCode = known ? e.exitCode : 1;
}
