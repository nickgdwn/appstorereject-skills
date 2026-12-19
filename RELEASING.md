# Releasing

Installs (the `skills` installer and the Claude Code plugin) read this repository's default branch. Merging to `main` is the release, with or without a tag.

## Version the plugin

Claude Code and the plugin directory only offer an update when the version changes. Raise `version` in `.claude-plugin/plugin.json` and both version fields in `.claude-plugin/marketplace.json` with every release. Never lower it.

## Ship after the app backend

A skill must not describe or send anything the production API does not accept yet. The scan skill has no support check of its own: `/api/scans/start` counts a scan before the API sees the framework, so releasing early uses up a developer's scan on a project that cannot be checked.

### Expo bare (`expo_bare`)

1. Deploy the app backend that accepts `expo_bare` on `/api/scan/checks` and `/api/scans/complete` to production.
2. Confirm it with one full scan of an Expo project that has native folders, using a maintainer's account and the skill from the unmerged branch.
3. Then merge the skill change to `main`.

If the backend drops `expo_bare` again, revert the skill change first.

## Before merging

```bash
./scripts/validate-skills.sh
node --test tests/*.test.js
claude plugin validate .
```
