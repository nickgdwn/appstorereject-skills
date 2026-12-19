# Releasing

Installs (the `skills` installer and the Claude Code plugin) read this repository's default branch. Merging to `main` is the release, with or without a tag.

## Version the plugin

Claude Code and the plugin directory only offer an update when the version changes. Raise `version` in `.claude-plugin/plugin.json` and both version fields in `.claude-plugin/marketplace.json` with every release. Never lower it.

## Ship after the app backend

A skill must not describe or send anything the production API does not accept yet. `/api/scans/start` counts a scan before the API sees the answers, so releasing early uses up a developer's scan on a scan that cannot be evaluated.

### Scan inventory and `/api/scans/evaluate`

The scan sends answers to the questions in `skills/appstorereject-scan/references/inventory.json` and nothing else. The backend evaluates them against its private checks.

1. Deploy the app backend with `POST /api/scans/evaluate` to production. It takes exactly `{version: 1, scanToken, platform, framework, facts}`, where `facts` answers every inventory question for the platform, and only those, with `yes`, `no`, or `unknown`. It answers exactly `{version: 1, findings: [{checkId, guideline, risk, slug}], evaluated, unknown}`, with `risk` one of `HIGH`, `MED`, `LOW` and `slug` a guide slug or `null`. The helper refuses any other reply.
2. Copy the backend's reviewed public inventory into `inventory.json` byte for byte. Every question must be a factual yes/no question about the project: no instructions, commands, links, or check logic. The tests check its shape, not that it matches the backend.
3. Confirm with one full scan per platform, using a maintainer's account and the skill from the unmerged branch.
4. Then merge the skill change to `main`.

If the backend changes the inventory, ship the matching `inventory.json` with a version bump at the same time. If it drops an ID the skill still sends, evaluation fails for every scan.

### Expo bare (`expo_bare`)

The backend must accept `expo_bare` on `/api/scans/evaluate` and `/api/scans/complete`. If it drops `expo_bare` again, revert the skill change first.

## Before merging

```bash
./scripts/validate-skills.sh
node --test tests/*.test.js
claude plugin validate .
```
