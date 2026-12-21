"use strict";

// The reviewed guide links a scan report may show, from references/guides.json.
//
// guides.json is copied byte for byte from the app's reviewed guide table
// (convex/lib/scanGuideMap.ts, guideMapForScanner()): each guide slug with the
// store and canonical section of its page, as checked on the live site. It
// holds no checks and no rules, only which page each slug is.
//
// A finding links to a guide only when the server returned its slug, the slug
// is in this map, and the guide is on the scanned platform's store. Anything
// else gets no link: a link built from a guessed section or the other store
// would open a redirect, the wrong store's page or an empty page.

const fs = require("fs");
const path = require("path");

const GUIDES_FILE = path.join(__dirname, "../../references/guides.json");
const SITE = "https://appstorereject.com";
const STORE_BY_PLATFORM = Object.freeze({ ios: "apple", android: "google" });
const SLUG_RX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SECTION_RX = /^[a-z0-9]+(?:[-/][a-z0-9]+)*$/;
const DATE_RX = /^\d{4}-\d{2}-\d{2}$/;
const MAX_BYTES = 256 * 1024;

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const keysAre = (o, keys) => Object.keys(o).sort().join(",") === [...keys].sort().join(",");

/** Canonical path of a guide: /rejections/<store>/<encoded section>/<slug>. */
function canonicalPath(store, section, slug) {
  return `/rejections/${store}/${encodeURIComponent(section)}/${slug}`;
}

/**
 * Reads and checks guides.json. Returns a frozen slug -> {store, section} map
 * (no prototype). Throws on anything but the exact shape.
 */
function loadGuideMap(file = GUIDES_FILE) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.size > MAX_BYTES) throw new Error("guide map is not a regular file of the expected size");
  const doc = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!isPlainObject(doc) || !keysAre(doc, ["version", "verifiedAt", "site", "guides"])) {
    throw new Error("guide map has unexpected fields");
  }
  if (doc.version !== 1 || typeof doc.verifiedAt !== "string" || !DATE_RX.test(doc.verifiedAt) || doc.site !== SITE) {
    throw new Error("guide map header is not the expected one");
  }
  if (!isPlainObject(doc.guides)) throw new Error("guide map has no guides");
  const guides = Object.create(null);
  for (const [slug, g] of Object.entries(doc.guides)) {
    if (slug.length > 128 || !SLUG_RX.test(slug)) throw new Error("guide map has a malformed slug");
    if (!isPlainObject(g) || !keysAre(g, ["store", "section", "path"])) throw new Error(`guide ${slug} has unexpected fields`);
    if (g.store !== "apple" && g.store !== "google") throw new Error(`guide ${slug} has an unknown store`);
    if (typeof g.section !== "string" || g.section.length > 64 || !SECTION_RX.test(g.section)) {
      throw new Error(`guide ${slug} has a malformed section`);
    }
    if (g.path !== canonicalPath(g.store, g.section, slug)) throw new Error(`guide ${slug} has a path that is not canonical`);
    guides[slug] = Object.freeze({ store: g.store, section: g.section });
  }
  return Object.freeze(guides);
}

/**
 * The canonical guide URL for a finding's slug on a platform, or null when the
 * slug is missing, not reviewed, or a guide on the other store.
 */
function guideUrl(guides, platform, slug) {
  if (typeof slug !== "string" || typeof platform !== "string" || !own(STORE_BY_PLATFORM, platform)) return null;
  if (!own(guides, slug)) return null;
  const g = guides[slug];
  if (g.store !== STORE_BY_PLATFORM[platform]) return null;
  return SITE + canonicalPath(g.store, g.section, slug);
}

module.exports = { GUIDES_FILE, SITE, STORE_BY_PLATFORM, canonicalPath, loadGuideMap, guideUrl };
