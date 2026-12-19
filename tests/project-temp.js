"use strict";

// Throwaway folders for tests that pass a project to the notes helpers. The
// helpers refuse projects in system folders, and /tmp (os.tmpdir() on Linux)
// is one, so these go in a private, hidden folder under the home folder.
const fs = require("fs");
const os = require("os");
const path = require("path");

// A new folder (mode 700, no links in its path), removed when the test ends.
function projectTemp(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.homedir(), ".asr-test-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

module.exports = { projectTemp };
