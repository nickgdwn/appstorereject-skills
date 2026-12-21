"use strict";

// Shared by manage-memory.js and render-notes-draft.js.
//
// 1. Sign-in details never live in .appstorereject/ or in the Notes draft.
//    The reviewer's demo account goes in App Store Connect's own Sign-In
//    Information fields. `testCredentials` only records whether sign-in is
//    required, as one of SIGN_IN_VALUES.
// 2. Files are read and written without following links, and only inside
//    folders that no other user can change.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const C = fs.constants;
const O_NOFOLLOW = C.O_NOFOLLOW || 0;
const MAX_TEXT_BYTES = 256 * 1024;

// The only values `items.testCredentials.value` may hold.
const SIGN_IN_VALUES = ["login-required", "no-login-required"];

// Free-text answers that say no sign-in is needed (older versions saved these).
const NO_LOGIN_TEXT = /^\s*(?:no(?:ne)?|n\/?a|not (?:required|needed)|no (?:login|log-?in|sign[- ]?in|account)(?: (?:is )?(?:required|needed))?)\s*\.?\s*$/i;

// Text that looks like it carries a secret: "password: x", "pwd=x", "PIN: 1234".
const SECRET_LABEL = /\b(?:password|passwd|passcode|passphrase|pwd|pin|otp|one[- ]time code|2fa code|api[ _-]?key|secret|access[ _-]?token|auth[ _-]?token|bearer)\b\s*(?:is\s*)?[:=]/i;

class UnsafePathError extends Error {}

function normalizeSignIn(value) {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  if (v === "") return "";
  if (SIGN_IN_VALUES.includes(v)) return v;
  if (NO_LOGIN_TEXT.test(value)) return "no-login-required";
  return null; // anything else may be a saved user name or password
}

function looksSecret(text) {
  return typeof text === "string" && SECRET_LABEL.test(text);
}

function currentUid() {
  return typeof process.getuid === "function" ? process.getuid() : null;
}

// Every folder from `dir` up to the root must be a real folder owned by you
// or root, and not writable by others unless it is sticky (like /tmp).
function assertTrustedDir(dir) {
  let real;
  try {
    real = fs.realpathSync(dir);
  } catch {
    throw new UnsafePathError(`${dir} does not exist`);
  }
  const uid = currentUid();
  let cur = real;
  for (;;) {
    const st = fs.lstatSync(cur);
    if (!st.isDirectory()) throw new UnsafePathError(`${cur} is not a folder`);
    if (process.platform !== "win32") {
      if (uid !== null && st.uid !== uid && st.uid !== 0) {
        throw new UnsafePathError(`${cur} is owned by another user`);
      }
      if ((st.mode & 0o022) !== 0 && (st.mode & 0o1000) === 0) {
        throw new UnsafePathError(`${cur} can be changed by other users`);
      }
    }
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return real;
}

// A path's own entry: missing (null), or a regular file / folder you own.
function lstatOwned(p, kind) {
  let st;
  try {
    st = fs.lstatSync(p);
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
  if (st.isSymbolicLink()) throw new UnsafePathError(`${p} is a link; refusing to use it`);
  if (kind === "file" && !st.isFile()) throw new UnsafePathError(`${p} is not a regular file`);
  if (kind === "dir" && !st.isDirectory()) throw new UnsafePathError(`${p} is not a folder`);
  const uid = currentUid();
  if (process.platform !== "win32" && uid !== null && st.uid !== uid) {
    throw new UnsafePathError(`${p} is owned by another user`);
  }
  return st;
}

// Read a small regular text file without following a link at its last part.
function readTextNoFollow(file, { maxBytes = MAX_TEXT_BYTES, requireOwned = true } = {}) {
  let fd;
  try {
    fd = fs.openSync(file, C.O_RDONLY | O_NOFOLLOW);
  } catch (e) {
    if (e.code === "ELOOP" || e.code === "EMLINK") throw new UnsafePathError(`${file} is a link; refusing to read it`);
    throw e;
  }
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) throw new UnsafePathError(`${file} is not a regular file`);
    const uid = currentUid();
    if (requireOwned && process.platform !== "win32" && uid !== null && st.uid !== uid) {
      throw new UnsafePathError(`${file} is owned by another user`);
    }
    if (st.size > maxBytes) throw new UnsafePathError(`${file} is larger than ${maxBytes} bytes`);
    return fs.readFileSync(fd, "utf8");
  } finally {
    fs.closeSync(fd);
  }
}

// Create a new file; never replaces or follows anything already there.
// Returns false if the path already exists.
function createExclusive(file, content, mode = 0o600) {
  let fd;
  try {
    fd = fs.openSync(file, C.O_WRONLY | C.O_CREAT | C.O_EXCL | O_NOFOLLOW, mode);
  } catch (e) {
    if (e.code === "EEXIST") return false;
    throw e;
  }
  try {
    fs.writeSync(fd, content);
    try { fs.fchmodSync(fd, mode); } catch { /* non-POSIX */ }
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  return true;
}

// Replace `file` with `content` through a new temp file and a rename, so a
// link planted at `file` is replaced, never written through.
function replaceAtomic(file, content, mode = 0o600) {
  const dir = path.dirname(file);
  const tmp = path.join(dir, `.${path.basename(file)}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`);
  if (!createExclusive(tmp, content, mode)) throw new UnsafePathError(`${tmp} already exists`);
  try {
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch { /* already gone */ }
    throw e;
  }
}

module.exports = {
  SIGN_IN_VALUES,
  UnsafePathError,
  normalizeSignIn,
  looksSecret,
  assertTrustedDir,
  lstatOwned,
  readTextNoFollow,
  createExclusive,
  replaceAtomic,
  O_NOFOLLOW,
};
