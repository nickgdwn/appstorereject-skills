#!/usr/bin/env node
"use strict";

// Detects the project's framework, platforms, and bundle ID. Read-only and
// bounded: it reads a few named config files (each under 1 MB), walks at most
// a few folders deep, never follows symbolic links, never runs a program, and
// skips dependency, build, and hidden folders. It reads no secrets.
//
// Framework precedence:
//   1. Expo (app.json "expo" key, or an "expo" dependency): expo_bare when an
//      ios/ or android/ folder exists, else expo_managed.
//   2. React Native CLI (a "react-native" dependency or react-native.config.*).
//   3. Native iOS (an .xcodeproj or .xcworkspace) or native Android (Gradle).
//      A project with both and no React Native or Expo is "unknown".
//   4. Anything else, including Flutter, is "unknown" with a reason.

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(process.argv[2] || ".");
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_DEPTH = 3;
const MAX_ENTRIES = 5000;
const SKIP_DIRS = new Set(["node_modules", "Pods", "build", "DerivedData", "vendor", "dist", ".git"]);
const BUNDLE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,254}$/;

function lstat(rel) {
  try {
    return fs.lstatSync(path.join(ROOT, rel));
  } catch {
    return null;
  }
}

const isDir = (rel) => Boolean(lstat(rel)?.isDirectory());
const isFile = (rel) => Boolean(lstat(rel)?.isFile());

function readText(rel) {
  const st = lstat(rel);
  if (!st || !st.isFile() || st.size > MAX_FILE_BYTES) return null;
  try {
    return fs.readFileSync(path.join(ROOT, rel), "utf8");
  } catch {
    return null;
  }
}

function readJson(rel) {
  const t = readText(rel);
  if (t === null) return null;
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
}

// Breadth-first walk that never follows links and stops after MAX_ENTRIES.
function walk(match) {
  const found = [];
  const queue = [{ rel: "", depth: 0 }];
  let seen = 0;
  while (queue.length && seen < MAX_ENTRIES) {
    const { rel, depth } = queue.shift();
    let entries;
    try {
      entries = fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (++seen > MAX_ENTRIES) break;
      const childRel = rel ? `${rel}/${e.name}` : e.name;
      if (match(e, childRel)) found.push(childRel);
      if (e.isDirectory() && depth < MAX_DEPTH && !SKIP_DIRS.has(e.name) && !e.name.startsWith(".") &&
          !e.name.endsWith(".xcodeproj") && !e.name.endsWith(".xcworkspace")) {
        queue.push({ rel: childRel, depth: depth + 1 });
      }
    }
  }
  return found;
}

const cleanId = (v) => (typeof v === "string" && BUNDLE_ID.test(v) && !v.includes("$") ? v : null);

function iosBundleId(prefix) {
  const plists = walk((e, rel) => e.isFile() && e.name === "Info.plist" && (!prefix || rel.startsWith(prefix)));
  for (const plist of plists) {
    const m = (readText(plist) || "").match(/<key>CFBundleIdentifier<\/key>\s*<string>([^<]+)<\/string>/);
    if (m && cleanId(m[1])) return m[1];
  }
  // Xcode projects usually keep the real value in the build settings.
  const projects = walk((e) => e.isDirectory() && e.name.endsWith(".xcodeproj"));
  for (const proj of projects) {
    if (prefix && !proj.startsWith(prefix)) continue;
    const m = (readText(`${proj}/project.pbxproj`) || "").match(/PRODUCT_BUNDLE_IDENTIFIER = "?([^";\s]+)"?;/);
    if (m && cleanId(m[1])) return m[1];
  }
  return null;
}

function androidBundleId(files) {
  for (const gf of files) {
    const m = (readText(gf) || "").match(/applicationId\s*=?\s*["']([^"']+)["']/);
    if (m && cleanId(m[1])) return m[1];
  }
  return null;
}

const ANDROID_GRADLE = ["android/app/build.gradle", "android/app/build.gradle.kts"];
const NATIVE_GRADLE = ["app/build.gradle", "app/build.gradle.kts", "build.gradle", "build.gradle.kts"];

const pkg = readJson("package.json");
const deps = pkg && typeof pkg === "object" ? { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) } : {};
const has = (name) => Object.prototype.hasOwnProperty.call(deps, name);
const appJson = readJson("app.json");
const expoConfig = appJson && typeof appJson.expo === "object" && appJson.expo ? appJson.expo : null;
const dynamicConfig = ["app.config.js", "app.config.ts", "app.config.mjs", "app.config.cjs"].find(isFile) || null;

const detectedFiles = {
  appJson: isFile("app.json"),
  appConfig: dynamicConfig,
  packageJson: Boolean(pkg),
  iosDir: isDir("ios"),
  androidDir: isDir("android"),
  xcodeproj: walk((e) => e.isDirectory() && (e.name.endsWith(".xcodeproj") || e.name.endsWith(".xcworkspace"))).length > 0,
  buildGradle: [...ANDROID_GRADLE, ...NATIVE_GRADLE].some(isFile),
  pubspec: isFile("pubspec.yaml"),
};

let framework = "unknown";
let platforms = [];
let bundleId = null;
let reason = null;
const notes = [];

if (expoConfig || has("expo")) {
  framework = detectedFiles.iosDir || detectedFiles.androidDir ? "expo_bare" : "expo_managed";
  const declared = Array.isArray(expoConfig?.platforms)
    ? expoConfig.platforms.filter((p) => p === "ios" || p === "android")
    : [];
  if (declared.length) platforms = [...new Set(declared)];
  else {
    if (expoConfig?.ios) platforms.push("ios");
    if (expoConfig?.android) platforms.push("android");
    if (!platforms.length) platforms = ["ios", "android"];
  }
  bundleId = cleanId(expoConfig?.ios?.bundleIdentifier) || cleanId(expoConfig?.android?.package);
  if (!bundleId && framework === "expo_bare") {
    bundleId = (detectedFiles.iosDir && iosBundleId("ios/")) || (detectedFiles.androidDir && androidBundleId(ANDROID_GRADLE)) || null;
  }
  if (dynamicConfig) notes.push(`${dynamicConfig} can change the Expo config; confirm the platform and bundle ID`);
} else if (has("react-native") || isFile("react-native.config.js") || isFile("react-native.config.ts")) {
  framework = "react_native_cli";
  if (detectedFiles.iosDir) platforms.push("ios");
  if (detectedFiles.androidDir) platforms.push("android");
  bundleId = (detectedFiles.iosDir && iosBundleId("ios/")) || (detectedFiles.androidDir && androidBundleId(ANDROID_GRADLE)) || null;
  if (!platforms.length) {
    framework = "unknown";
    reason = "React Native project without an ios/ or android/ folder";
  }
} else if (detectedFiles.pubspec) {
  reason = "Flutter projects are not supported";
} else if (detectedFiles.xcodeproj && detectedFiles.buildGradle) {
  reason = "both an Xcode project and a Gradle build without React Native or Expo; the scanner cannot tell which app to check";
} else if (detectedFiles.xcodeproj) {
  framework = "native_ios";
  platforms = ["ios"];
  bundleId = iosBundleId(null);
} else if (detectedFiles.buildGradle) {
  framework = "native_android";
  platforms = ["android"];
  bundleId = androidBundleId([...ANDROID_GRADLE, ...NATIVE_GRADLE]);
} else {
  reason = "no supported iOS or Android project found";
}

const result = { framework, platforms, bundleId, detectedFiles };
if (reason) result.reason = reason;
if (notes.length) result.notes = notes;
process.stdout.write(JSON.stringify(result, null, 2) + "\n");
