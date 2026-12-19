#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");

const args = process.argv.slice(2);
const projectPath = args[0] || ".";
let graphFilePath = null;

for (let i = 1; i < args.length; i++) {
  if (args[i] === "--graph-file" && args[i + 1]) {
    graphFilePath = args[i + 1];
    i++;
  }
}

if (!graphFilePath) {
  process.stderr.write("Usage: evaluate-section.js <project-path> --graph-file <path>\n");
  process.exit(1);
}

let graph;
try {
  graph = JSON.parse(fs.readFileSync(graphFilePath, "utf8"));
} catch (e) {
  process.stderr.write(`Error reading graph file: ${e.message}\n`);
  process.exit(1);
}

// Stops grep and find from reading a path such as "-app" as an option or expression.
const searchRoot = /^[-!(),]/.test(projectPath) ? `./${projectPath}` : projectPath;

const SOURCE_EXTENSIONS = ["ts", "tsx", "js", "jsx", "swift", "m", "h", "kt", "java", "xml", "json"];
const INCLUDE_ARGS = SOURCE_EXTENSIONS.map((ext) => `--include=*.${ext}`);

// Reject patterns with shell-unsafe characters (only allow alphanumeric, dots, stars, hyphens, underscores, slashes, spaces)
const SAFE_PATTERN = /^[a-zA-Z0-9_.*?\-\/ @:{}()+,]+$/;
function sanitizePattern(p) {
  if (typeof p !== "string" || !SAFE_PATTERN.test(p)) return null;
  return p;
}

function grepProject(patterns) {
  for (const pattern of patterns) {
    const safe = sanitizePattern(pattern);
    if (!safe) continue;
    try {
      const result = execFileSync(
        "grep",
        ["-rl", ...INCLUDE_ARGS, "-m", "1", "-e", safe, "--", searchRoot],
        { encoding: "utf8", timeout: 10000, stdio: ["ignore", "pipe", "ignore"] }
      );
      if (result.trim()) return { found: true, pattern, file: result.trim().split("\n")[0] };
    } catch {}
  }
  return { found: false };
}

function checkDependencies(patterns) {
  const depFiles = [
    "package.json", "ios/Podfile", "ios/Podfile.lock",
    "android/app/build.gradle", "Podfile", "app/build.gradle",
  ];
  for (const file of depFiles) {
    try {
      const content = fs.readFileSync(path.join(projectPath, file), "utf8").toLowerCase();
      for (const pattern of patterns) {
        if (content.includes(pattern.toLowerCase())) {
          return { found: true, pattern, file };
        }
      }
    } catch {}
  }
  return { found: false };
}

function checkFiles(patterns) {
  for (const pattern of patterns) {
    const safe = sanitizePattern(pattern);
    if (!safe) continue;
    // find exits non-zero on an unreadable folder but still prints its matches,
    // so use the output unless the search timed out.
    const { stdout, error } = spawnSync(
      "find",
      [searchRoot, "-name", safe, "-maxdepth", "5"],
      { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "ignore"] }
    );
    if (error?.code === "ETIMEDOUT") continue;
    const file = (stdout || "").split("\n")[0].trim();
    if (file) return { found: true, pattern, file };
  }
  return { found: false };
}

const results = [];
const sectionsToScan = [];

for (const section of graph.sections) {
  const conditions = section.skipCondition?.allOf || [];

  if (conditions.length === 0) {
    results.push({ section: section.section, skip: false, reason: "Always checked" });
    sectionsToScan.push(section.section);
    continue;
  }

  let allMet = true;
  let failReason = "";

  for (const condition of conditions) {
    if (condition.noImports) {
      const result = grepProject(condition.noImports);
      if (result.found) { allMet = false; failReason = `Found ${result.pattern} in ${result.file}`; break; }
    }
    if (condition.noDependencies) {
      const result = checkDependencies(condition.noDependencies);
      if (result.found) { allMet = false; failReason = `Found ${result.pattern} in ${result.file}`; break; }
    }
    if (condition.noFiles) {
      const result = checkFiles(condition.noFiles);
      if (result.found) { allMet = false; failReason = `Found ${result.pattern} at ${result.file}`; break; }
    }
  }

  if (allMet) {
    results.push({ section: section.section, skip: true, reason: `No matching imports, dependencies, or files found for ${section.label}` });
  } else {
    results.push({ section: section.section, skip: false, reason: failReason });
    sectionsToScan.push(section.section);
  }
}

process.stdout.write(JSON.stringify({ results, sectionsToScan }, null, 2) + "\n");
