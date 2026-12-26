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

// Deliberately strict: a refused answer only needs rewording, but a saved
// password can't be taken back. No pattern can spot every password, so nothing
// relies on this for text an older version saved as a sign-in or a draft; see
// legacySecrets and hasSavedDraft.
const EMAIL = /[^\s@"'<>]+@[^\s@"'<>]+\.[A-Za-z]{2,}/;
const WEAK_LABEL = /\b(?:pin|otp|one[- ]time code|2fa code|api[ _-]?key|secret|access[ _-]?token|auth[ _-]?token|bearer|user ?name|user ?id)\b["'`]*\s*(?:(?:is|=|:)\s*\S|\S*\d)/i;
const PASSWORD = /(?:password|passwd|passcode|passphrase|\bpwd|\bpw)s?(?![a-z])/gi;
// Words that can follow "password" or "password is" in a normal sentence.
const PLAIN_WORDS = new Set((
  "a account accounts and are as at authentication based because before by can change changes confirmation creation entry " +
  "email field fields flow flows for form from generator hashing hint if in input is isn't login logins manager managers " +
  "management may must needed never no not of on only option optional or passkey passkeys policy prompt protected protection " +
  "recovery required requirements reset resets rules screen screens sent setup sign sign-in sign-up storage stored strength " +
  "support that the they through to update updates vault vaults via we when which will with without you"
).split(" "));
const KNOWN_TERMS = /^(?:oauth2?|auth0|web3|base64|sha-?\d+|argon2\w*|pbkdf2|ios\d*|s3|2fa|mfa)$/i;

const trimWord = (w) => w.replace(/^["'`([{<]+|["'`)\]}>.,;!?]+$/g, "");
// A word no sentence would use: letters mixed with digits or inner symbols.
function looksRandom(word) {
  const w = trimWord(word);
  return w.length >= 6 && !KNOWN_TERMS.test(w) && /[A-Za-z]/.test(w) && (/\d/.test(w) || /[!@#$%^&*+=?~]/.test(w));
}

function looksSecret(text) {
  if (typeof text !== "string") return false;
  if (EMAIL.test(text) || WEAK_LABEL.test(text)) return true;
  for (const m of text.matchAll(PASSWORD)) {
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 120);
    if (/^["'`]*\s*[:=]/.test(after)) return true;
    // The first word after the label has to be one a sentence would use.
    if (!/^["'`)]*[.!?;](?:\s|$)/.test(after)) {
      const words = after.split(/[\s,/|\u2013\u2014>-]+/).map(trimWord).filter(Boolean);
      const next = /^(?:is|are|was)$/i.test(words[0] || "") ? words[1] : words[0];
      if (next && !PLAIN_WORDS.has(next.toLowerCase())) return true;
    }
    if (after.split(/\s+/).some(looksRandom)) return true;
  }
  // A whole answer that is one random word, or "name / random word".
  const parts = text.trim().split(/\s*[/|]\s*|\s+/);
  return parts.length <= 2 && looksRandom(parts[parts.length - 1]);
}

// The words of a sign-in an older version saved: from testCredentials, and
// from section 3 of the draft it saved below the frontmatter. Matched exactly,
// so a password is caught in another answer even with nothing around it.
function legacySecrets(parsed, raw) {
  const sources = [];
  const item = parsed && parsed.items && typeof parsed.items === "object" ? parsed.items.testCredentials : null;
  const value = item && typeof item === "object" ? item.value : item;
  if (value !== null && value !== undefined && !(typeof value === "string" && normalizeSignIn(value) !== null)) {
    sources.push(typeof value === "string" ? value : JSON.stringify(value));
  }
  const section = bodyOf(raw).match(/^\s*(?:#+\s*)?3\.[^\n]*\n([\s\S]*?)(?=^\s*(?:#+\s*)?4\.|(?![\s\S]))/m);
  if (section && !/^(?:Sign-in is required|No sign-in is required|\[TODO)/.test(section[1].trim()) && normalizeSignIn(section[1]) === null) {
    sources.push(section[1]);
  }
  const words = new Set();
  for (const s of sources) {
    words.add(s.trim());
    for (const w of s.split(/[\s,/|:="'{}]+/)) {
      if (w.length >= 4 && !/^(?:user|username|name|email|login|password|pass|account|demo|test|none|required|the|and|with|sign|value)$/i.test(w)) words.add(w);
    }
  }
  words.delete("");
  return [...words].filter((w) => w.length >= 4);
}

const holdsLegacySecret = (text, secrets) => typeof text === "string" && secrets.some((s) => text.includes(s));

function bodyOf(raw) {
  const m = String(raw || "").match(/^---\r?\n[\s\S]*?\r?\n---[^\n]*\n?([\s\S]*)$/);
  return m ? m[1] : "";
}

// Lines the templates put below the frontmatter. Anything else there is a
// draft from an older version, or a hand edit: never shown, always flagged.
const TEMPLATE_BODY = new Set([
  "## Latest Draft (paste into App Store Connect \u2192 App Review Notes)",
  "_No draft yet \u2014 run `appstorereject-scan` to generate one._",
  "_Sign-in details are never saved in this file. Enter the reviewer's demo account in App Store Connect \u2192 App Review Information \u2192 Sign-In Information._",
  "_Drafts aren't saved here. Run `appstorereject-scan` to make one from the answers above._",
]);
const hasSavedDraft = (raw) => bodyOf(raw).split(/\r?\n/).some((l) => l.trim() && !TEMPLATE_BODY.has(l.trim()));

class UnsafePathError extends Error {}

function normalizeSignIn(value) {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  if (v === "") return "";
  if (SIGN_IN_VALUES.includes(v)) return v;
  if (NO_LOGIN_TEXT.test(value)) return "no-login-required";
  return null; // anything else may be a saved user name or password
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
  legacySecrets,
  holdsLegacySecret,
  hasSavedDraft,
  assertTrustedDir,
  lstatOwned,
  readTextNoFollow,
  createExclusive,
  replaceAtomic,
  O_NOFOLLOW,
};
