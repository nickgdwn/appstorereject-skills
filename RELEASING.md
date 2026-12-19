# Releasing

Installs (`npx skills add` and the Claude Code plugin) read this repository's default branch. Merging to `main` is the release, with or without a tag.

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
node --test tests/docs.test.js
```
