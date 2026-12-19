# App Store Reject — Agent Skills

Official [Agent Skills](https://agentskills.io) for resolving and preventing App Store and Google Play rejections.

Agent Skills are instruction files and helper scripts that your AI coding agent reads and follows. They are not a standalone command-line program: you install them, then ask your agent to scan or resolve. They are written for agents that can read files and run shell commands. The [skills installer](https://github.com/vercel-labs/skills) can install them for Claude Code, Cursor, GitHub Copilot, Codex, Gemini CLI, and other agents it supports.

## Installation

Run these in your app's project folder. The `npx skills` installer declares that it requires Node.js 22.20 or newer.

```bash
# See what the repository offers without installing anything
npx skills add nickgdwn/appstorereject-skills --list

# All three skills (recommended)
npx skills add nickgdwn/appstorereject-skills

# Just the pre-submission scanner
npx skills add nickgdwn/appstorereject-skills --skill appstorereject-scan

# Just the rejection resolver
npx skills add nickgdwn/appstorereject-skills --skill appstorereject-resolve
```

In Claude Code, you can instead install all three as one plugin. Run these one at a time:

```
/plugin marketplace add nickgdwn/appstorereject-skills
/plugin install appstorereject@appstorereject-skills
```

## Skills

| Skill | Purpose |
|---|---|
| `appstorereject` | Hub — routes to the right workflow and documents API access |
| `appstorereject-scan` | Pre-submission scan — checks your codebase for common rejection triggers |
| `appstorereject-resolve` | Post-rejection resolution — looks up rejections, plans fixes, and drafts appeal letters |

## Authentication

Searching and reading rejection guides needs no key. Scanning needs an API key from a free account.

Sign in and create a key at [appstorereject.com/settings/api-keys](https://appstorereject.com/settings/api-keys). The key is shown once, and you can hold up to 5. Set it in the shell that starts your agent:

```bash
export ASR_API_KEY=asr_your_key_here
```

Or save it as `{"apiKey":"asr_your_key_here"}` in `~/.appstorereject/config.json`, readable only by you (`chmod 600`). The environment variable wins if both are set. The skills have your agent read the key and put it in API requests, so it can appear in your agent's context and transcripts.

## What is free

| Operation | API key |
|---|---|
| Search, browse categories, and read guideline changes | No |
| Read full guides: resolution steps, community solutions, and before/after examples where a guide has them | No |
| Run a pre-submission scan | Yes, free account |
| Report how you resolved or appealed a rejection | Yes |
| Manage API keys through the API | Yes |

### Scan allowance

A free account allows **3 apps** (distinct bundle IDs) and **12 scans per calendar month** (UTC). The app limit does not reset monthly.

A scan counts as soon as it starts, even if you stop before the end. Scanning iOS and Android separately uses two scans. A scan must finish within 1 hour of starting.

### Rate limits

Without a key, each API endpoint allows 20 requests per minute from one IP address. With a key, rejection-detail lookups and most scan requests allow 100 per minute. Search and browsing stay at 20 per minute either way.

## Supported projects

The scanner supports:

- Native iOS (Swift or Objective-C, Xcode projects)
- Native Android (Kotlin or Java, Gradle projects)
- Expo managed workflow (an `app.json` with an `expo` key, and no `ios/` or `android/` folder)
- React Native CLI
- Expo projects with an `ios/` or `android/` folder (bare workflow or prebuild), **only when the API accepts them**. The scanner checks this before starting, and stops without using a scan if it does not.

It does **not** support Flutter or other frameworks. Projects configured only through `app.config.js` or `app.config.ts` may be detected incorrectly, so confirm the platform the scanner reports. Rejection lookups work for any project.

## What runs where

**On your machine:** the helper scripts detect your project type, decide which check sections apply, format the report, and save your App Review notes answers.

**In your AI agent:** your agent runs the checks, reads your code, proposes fixes, and drafts appeal letters. The skills do not upload your source files to App Store Reject. If your agent uses a hosted model, what it reads is sent to that model's provider under the provider's data terms. A model that runs on your own machine may keep it there; check your agent's settings.

**Sent to App Store Reject:**

- Skill version and name, when a scan begins
- Search terms, guideline codes, and guide identifiers you look up
- For Expo projects with an `ios/` or `android/` folder: a support check naming the platform and framework, sent without your key before a scan starts
- Your API key, if one is set, with authenticated requests and rejection-detail lookups
- For a scan: bundle ID, platform, framework, scan type (first submission or update), the check sections that apply, and the scan token
- For each finding: guideline code, confidence, check ID, and a short summary of up to 200 characters that your agent writes
- When you report an outcome: bundle ID, guideline code, guide identifier, platform, and whether you resolved, appealed, or abandoned it. Resolved and appealed reports raise that guide's public sighting count.

App Store Reject also records usage analytics for completed scans and outcome reports, linked to your account. See the [privacy policy](https://appstorereject.com/privacy).

**Downloaded from the API:** the list of checks. It is not in this repository, and it can change between scans. Read it, and the skills themselves, with the same care as anything else your agent follows.

### Local files

On a first submission, the scanner asks questions for your App Review notes. It saves the answers to `.appstorereject/memory.md` in your project and adds that folder to `.gitignore`. These answers are not sent to App Store Reject, but your agent reads them.

A reviewer test login is stored in that file in **plain text**. Use a throwaway test account, and check whether your project folder syncs to a cloud drive.

The scan also writes temporary files to `/tmp/asr-<scanToken>/`, which can include those answers. Its last step deletes the folder. If a scan stops early, delete it yourself.

## Requirements

- Node.js. The scanner's helper scripts run with `node`, however you install the skills; no minimum version has been tested for them
- Node.js 22.20 or newer for the `npx skills` installer (the requirement declared by `skills` 1.11.0)
- macOS, Linux, or WSL, with `bash`, `curl`, `find`, and `grep`

## Limitations

- A scan covers only its defined checks. A clean report does not mean Apple or Google will approve your app.
- Your AI agent runs the checks, so expect false positives and misses. Review every finding and proposed change.
- Several guides can share a guideline code, and a code lookup returns only one of them. Search by the wording of your rejection, then confirm the match.
- Search covers Apple unless you pass `store=google`.
- Guides and appeal drafts are starting points. Check them against the current Apple or Google guideline text.

## Contributing

```bash
./scripts/validate-skills.sh
node --test tests/docs.test.js
```

## License

MIT
