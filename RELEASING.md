# Releasing

Installs (the `skills` installer and the Claude Code plugin) read this repository's default branch. Merging to `main` is the release, with or without a tag.

## Version the plugin

Claude Code and the plugin directory only offer an update when the version changes. Raise `version` in `.claude-plugin/plugin.json` and both version fields in `.claude-plugin/marketplace.json` with every release. Never lower it.

## Ship after the app backend and the CLI

A skill must not describe or send anything the production API or the published CLI doesn't accept yet. `/api/scans/start` counts a scan before the API sees the answers, so releasing early uses up a developer's scan on a scan that can't be evaluated.

1. Deploy the app backend with `GET /api/scans/capabilities` and `POST /api/scans/evaluate` to production. `/api/scans/complete` must also store the optional `unknown` count and show it on the dashboard. The skills tell developers it's saved, and an older backend drops it without an error.
2. Publish the `appstorereject` CLI release that has `agent evaluate` (0.2.0 or newer). `agent start` must require `inventorySha256`, compare it with `/api/scans/capabilities` before it starts a scan, and stop on any difference. `agent evaluate` takes `{sessionId, framework, facts}` and answers exactly `{version: 1, findings: [{checkId, guideline, risk, slug}], evaluated, unknown}`. The helper refuses any other reply. `agent complete` must also accept `allowPartial: true` for a scan with some checks settled and some not, and never forward it to the API. It must send `unknown` from the scan's latest evaluation, including 0, and refuse an `unknown` field in its input. It must also require `expectedUnknown`, the count the developer approved, including 0. If that differs from the latest evaluation's count, it stops with `coverage_changed` before it sends anything, even when the findings are the same. It never forwards `expectedUnknown`.
3. Copy the backend's reviewed public inventory (`tests/fixtures/scan-fact-inventory.json` in the app) into `skills/appstorereject-scan/references/inventory.json` byte for byte. Every question must be a factual yes or no question about the project, with no instructions, commands, links, or check logic. `tests/asr-cli.test.js` pins its fingerprint. Update it with the app's `tests/scanCapabilities.test.ts`.
4. Copy the backend's reviewed guide map (`guideMapForScanner()` in `convex/lib/scanGuideMap.ts`, written as `JSON.stringify(map, null, 2)` plus a newline) into `references/guides.json` byte for byte. It holds only guide slugs with their store, section, and path. `format-report.js` links a finding only to a guide in this map on the scanned platform's store.
5. Confirm with one full scan per platform, using a maintainer's account and the skill from the unmerged branch.
6. Then merge the skill change to `main`.

If the backend changes the inventory or the guide map, ship the matching file with a version bump at the same time. Until developers update, their scans stop before they start, with no scan used.

`expo_bare` is sent as is to `agent evaluate` and saved as `react-native` by `agent complete`, matching `convex/lib/scanFramework.ts` in the app. If the backend drops `expo_bare`, revert the skill change first.

## Before merging

```bash
./scripts/validate-skills.sh
node --test tests/*.test.js
claude plugin validate .
```
