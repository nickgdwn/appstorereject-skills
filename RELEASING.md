# Releasing

Installs (the `skills` installer and the Claude Code plugin) read this repository's default branch. Merging to `main` is the release, with or without a tag.

## Version the plugin

Claude Code and the plugin directory only offer an update when the version changes. Raise `version` in `.claude-plugin/plugin.json` and both version fields in `.claude-plugin/marketplace.json` with every release. Never lower it.

## Ship after the app backend

A skill must not describe or send anything the production API does not accept yet. `/api/scans/start` counts a scan before the API sees the answers, so releasing early uses up a developer's scan on a scan that cannot be evaluated.

### Scan inventory and `/api/scans/evaluate`

The scan sends answers to the questions in `skills/appstorereject-scan/references/inventory.json` and nothing else. The backend evaluates them against its private checks.

1. Deploy the app backend with `POST /api/scans/evaluate` to production. It takes exactly `{version: 1, scanToken, platform, framework, facts}`, where `facts` answers every inventory question for the platform, and only those, with `yes`, `no`, or `unknown`. It answers exactly `{version: 1, findings: [{checkId, guideline, risk, slug}], evaluated, unknown}`, with `risk` one of `HIGH`, `MED`, `LOW` and `slug` a guide slug or `null`. The helper refuses any other reply. `POST /api/rejections/report` answers exactly `{received: true}`, or, for a reviewer test account, exactly `{received: true, recorded: false, reason: "reviewer_test_account"}`; the helper refuses anything else there too.
2. Copy the backend's reviewed public inventory (`tests/fixtures/scan-fact-inventory.json` in the app) into `inventory.json` byte for byte. Every question must be a factual yes/no question about the project: no instructions, commands, links, or check logic. `tests/scan-evaluate.test.js` pins the inventory fingerprint; update it with the app's `tests/scanCapabilities.test.ts`.
   The backend must also serve `GET /api/scans/capabilities`, public, answering exactly `{version: 1, inventorySha256}`: the SHA-256 of `JSON.stringify` of the inventory array with keys in the order `id`, `question`, `platforms`. Before `send scan-start` the helper fetches it without the key and compares it with the bundled inventory. On any difference or unexpected reply it stops (exit 7) before starting a scan, so a skill and backend that disagree never use up a developer's scan.
3. Copy the backend's reviewed guide map (`guideMapForScanner()` in `convex/lib/scanGuideMap.ts`, written as `JSON.stringify(map, null, 2)` plus a newline) into `skills/appstorereject-scan/references/guides.json` byte for byte. It lists only guide slugs with their store, canonical section and path; it holds no checks or rules. The app's `tests/scripts/companion-scan-integration.test.ts` refuses a copy that differs. `format-report.js` links a finding only to a slug in this map on the scanned platform's store, so a guide missing from the map shows "none yet".
4. Confirm with one full scan per platform, using a maintainer's account and the skill from the unmerged branch.
5. Then merge the skill change to `main`.

If the backend changes the inventory or the reviewed guide map, ship the matching `inventory.json` or `guides.json` with a version bump at the same time. Until developers update, their scans stop at the preflight check with no scan used.

### Expo bare (`expo_bare`)

The backend must accept `expo_bare` on `/api/scans/evaluate` and `/api/scans/complete`. If it drops `expo_bare` again, revert the skill change first.

## Before merging

```bash
./scripts/validate-skills.sh
node --test tests/*.test.js
claude plugin validate .
```
