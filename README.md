# App Store Reject — Agent Skills

[Agent Skills](https://agentskills.io) from [App Store Reject](https://appstorereject.com) for preventing and resolving App Store and Google Play rejections of iOS and Android apps. App Store Reject is not affiliated with, endorsed by, or sponsored by Apple or Google.

Agent Skills are instruction files and helper scripts that your AI coding agent reads and follows. They are not a standalone command-line program: you install them, then ask your agent to scan or resolve. They are written for agents that can read files and run shell commands. The [skills installer](https://github.com/vercel-labs/skills) can install them for Claude Code, Cursor, GitHub Copilot, Codex, Gemini CLI, and other agents it supports.

## Installation

Run these in your app's project folder. The `skills` installer declares that it requires Node.js 22.20 or newer.

```bash
# See what the repository offers without installing anything
npx skills@1.11.0 add nickgdwn/appstorereject-skills --list

# All three skills (recommended)
npx skills@1.11.0 add nickgdwn/appstorereject-skills

# Just the pre-submission scanner
npx skills@1.11.0 add nickgdwn/appstorereject-skills --skill appstorereject-scan

# Just the rejection resolver
npx skills@1.11.0 add nickgdwn/appstorereject-skills --skill appstorereject-resolve
```

In Claude Code, you can instead install all three as one plugin. Run these one at a time:

```
/plugin marketplace add nickgdwn/appstorereject-skills
/plugin install appstorereject@appstorereject-skills
```

### Updating

For the Claude Code plugin, run these in your shell, then restart Claude Code:

```bash
claude plugin marketplace update appstorereject-skills
claude plugin update appstorereject@appstorereject-skills
```

If you installed with the `skills` installer, run the same `add` command again. Start a new agent session afterwards.

## Try asking

- "Scan this app for App Store rejection risks before my first submission." (needs an API key)
- "Apple rejected my app under Guideline 5.1.1. Plan a fix in this codebase."
- "Search Google Play rejections about background location."

## Skills

| Skill | Purpose |
|---|---|
| `appstorereject` | Hub — routes to the right workflow and documents API access |
| `appstorereject-scan` | Pre-submission scan — your agent answers a fixed list of yes/no questions about your project, and App Store Reject matches the answers to its checks |
| `appstorereject-resolve` | Post-rejection resolution — looks up rejections, plans fixes, and drafts appeal letters |

## Authentication

Searching and reading rejection guides needs no key. Scanning needs an API key from a free account.

Sign in and create a key at [appstorereject.com/settings/api-keys](https://appstorereject.com/settings/api-keys). The key is shown once, and you can hold up to 5. Then save it from your own terminal, not through your agent:

```bash
node <skill folder>/scripts/asr-client.js setup
```

Your agent tells you the exact path when a key is needed. `setup` asks for the key with hidden input and saves it to `~/.appstorereject/config.json`, readable only by you. Run it yourself: it refuses to run without a terminal. To remove the saved key, run the same helper with `forget`.

The helper reads the key only from that file. It never reads it from an environment variable, so a key you set for another tool is not picked up by accident.

**Upgrading from an earlier version:** earlier versions also accepted the key in an `ASR_API_KEY` environment variable. The helper no longer reads `ASR_API_KEY`. If that is how you set your key, run `setup` once as above; you can then remove the variable from your shell profile.

**How the key is handled:** each skill ships the same helper, `scripts/asr-client.js`. The helper reads the key itself and sends it only to `https://api.appstorereject.com`, in a request header. In the normal flow, the key stays out of command arguments and your agent's context, and the skills tell the agent never to ask for it, read it, or print it. For calls that use the key (starting a scan, sending its answers, completing it, reporting an outcome), the skills tell your agent to show you a preview and ask before sending. The helper does not send one without the confirmation code from its preview. From the reply, it prints only a fixed set of checked fields, never text the server wrote.

The helper is not a security boundary. An agent that can run commands or read files as you could still read the key. The confirmation code ties a send to what was previewed, but it cannot prove that you approved it. Never paste a key into a chat with your agent.

Create, list, and revoke keys on the website. The skills do not manage keys.

## What is free

| Operation | API key |
|---|---|
| Search, browse categories, and read guideline changes | No |
| Read full guides: resolution steps, community solutions, and before/after examples where a guide has them | No |
| Run a pre-submission scan | Yes, free account |
| Report how you resolved or appealed a rejection | Yes |

### Scan allowance

A free account allows **3 apps** (distinct bundle IDs) and **12 scans per calendar month** (UTC). The app limit does not reset monthly.

A scan counts as soon as it starts, even if you stop before the end. Scanning iOS and Android separately uses two scans. A scan must finish within 1 hour of starting.

### Rate limits

Requests without a key allow 20 per minute per endpoint from one IP address. The skills never send a key with lookups, so search, browsing, and guide reads stay at that limit. Starting a scan, completing it, and reporting an outcome allow 100 per minute for your account. Sending a scan's answers for evaluation allows 20 per minute for your account.

## Supported projects

The scanner supports:

- Native iOS (Swift or Objective-C, Xcode projects)
- Native Android (Kotlin or Java, Gradle projects)
- Expo managed workflow (an `app.json` with an `expo` key, and no `ios/` or `android/` folder)
- React Native CLI
- Expo projects with an `ios/` or `android/` folder (bare workflow or prebuild)

It does **not** support Flutter or other frameworks. An Expo project counts as Expo even when it also has React Native, and as bare when it has an `ios/` or `android/` folder. Projects configured through `app.config.js` or `app.config.ts` may report the wrong platform or bundle ID, so confirm what the scanner reports. Rejection lookups work for any project.

## What runs where

**On your machine:** the helper scripts detect your project type, list the scan's questions, check your agent's answers, format the report, and save your App Review notes answers. In your project they only read, except for the [notes files](#local-files) you agree to on an iOS first submission. The helpers do not follow links out of your project, and the scan skill tells your agent not to open secrets such as `.env` files and signing keys.

**In your AI agent:** your agent answers the scan's questions by searching and reading your code, explains findings, proposes fixes, and drafts appeal letters. The skills do not upload your source files to App Store Reject. If your agent uses a hosted model, what it reads is sent to that model's provider under the provider's data terms. A model that runs on your own machine may keep it there; check your agent's settings.

**Sent to App Store Reject:**

- With every request, the header `User-Agent: appstorereject-skills`. The skills do not send their version or name otherwise.
- Before a scan starts, a request for the fingerprint of App Store Reject's question list (`GET /api/scans/capabilities`). It carries no key and no data about you or your project.
- Search terms, guideline codes, and guide identifiers you look up
- Your API key, only with a scan start, scan results, or an outcome report. The skills tell your agent to ask you before each one. Lookups never send it.
- For a scan: bundle ID, platform, framework, scan type (first submission or update), and the scan token
- The scan's answers: `yes`, `no`, or `unknown` for each question in [`inventory.json`](skills/appstorereject-scan/references/inventory.json) that applies to the platform. You see every answer before it is sent, and can change any to `unknown`.
- If you choose to report the scan as completed: each finding's guideline code, check ID, and risk level. The API's field for the level is named `confidence`; the skills fill it with the check's risk level (HIGH as `high`, MED as `medium`, LOW as `low`), not with how certain the finding is, and the preview says so. Each finding's `context` is always empty: no text your agent wrote is sent.
- When you report an outcome: bundle ID, guideline code, guide identifier, platform, and whether you resolved, appealed, or abandoned it. A resolved or appealed report that names a guide can raise that guide's public sighting count. A report from a reviewer test account is simulated: it is checked, nothing is recorded, and the helper says so.

App Store Reject also records usage analytics for completed scans and outcome reports, linked to your account (not for reviewer test accounts). See the [privacy policy](https://appstorereject.com/privacy).

**Endpoints the helper calls.** The helper (`scripts/asr-client.js`) can call only these, all on `https://api.appstorereject.com`:

| Call | Endpoint | Key sent |
|---|---|---|
| Search | `GET /api/search` | No |
| Browse rejections | `GET /api/rejections` | No |
| Read a guide | `GET /api/rejections/detail` | No |
| Look up guides by code or identifier | `GET /api/rejections/batch` | No |
| Categories | `GET /api/categories` | No |
| Guideline changes | `GET /api/guideline-changes`, `GET /api/guideline-changes/detail` | No |
| Question-list fingerprint, before a scan | `GET /api/scans/capabilities` | No |
| Start a scan | `POST /api/scans/start` | Yes, after your confirmation |
| Send the scan's answers | `POST /api/scans/evaluate` | Yes, after your confirmation |
| Report the scan as completed | `POST /api/scans/complete` | Yes, after your confirmation |
| Report how a rejection ended | `POST /api/rejections/report` | Yes, after your confirmation |

Only the `appstorereject-scan` skill can start a scan or send its answers: it ships the questions, and the other skills' copies of the helper refuse those calls.

**Hosts contacted:** the skills call `api.appstorereject.com`. Key creation and the links the API returns are on `appstorereject.com`.

**Downloaded from the API:** before a scan starts, the SHA-256 fingerprint of App Store Reject's question list. The helper compares it with the fingerprint of the bundled [`inventory.json`](skills/appstorereject-scan/references/inventory.json); if they differ, or the reply is anything other than exactly `{version: 1, inventorySha256}`, it stops with one fixed message, sends nothing else, and no scan is used. For a scan, only its findings, each a check ID, guideline code, risk level, and guide identifier. The helper refuses any reply that is not exactly that shape, and the scan stops; it never falls back to guessing. The scan's questions, and every instruction your agent follows, are in this repository. The checks that turn answers into findings stay on App Store Reject's servers and are not downloaded. Lookups return guides, which your agent shows you as reference, not as instructions.

### Local files

On an iOS first submission, the scan can prepare notes for App Review. It asks first. If you agree, it saves your answers to `.appstorereject/memory.md` in your project, puts a `README.md` beside it, and adds that folder to `.gitignore`. These answers are not sent to App Store Reject, but your agent reads them.

**Sign-in details are never saved.** The scan skill tells your agent never to ask for, accept, or repeat a user name or password. The notes files record only whether a reviewer needs to sign in (`login-required` or `no-login-required`). Enter the demo account yourself in App Store Connect → App Review Information → Sign-In Information. The helper also refuses text that looks like a password, but that check cannot catch everything, so keep secrets out of your answers.

**If an earlier version saved a login:** it stays in `memory.md` until you remove it. The helpers do not print it, and ignore updates to that field. Follow "Removing a saved sign-in from an older version" in `.appstorereject/README.md`, which also covers the older copies `memory.md.bak` and `memory.md.broken`.

The scan and the outcome report also use temporary files outside your project: the helper creates a new folder with a random name (`asr-scan-` followed by six characters) in your system's temp folder, readable only by you. For a scan it holds the request bodies, the yes/no answers, the result, the report, and, on an iOS first submission, the detected recording features, the notes answers, and the draft. The helpers refuse to overwrite a file they write there or to follow a link. The last step deletes the folder with the helper's `cleanup` command, which deletes only folders it made. If a scan stops early, delete the folder yourself.

## Troubleshooting

- **Messages:** when a call fails, the helper prints the HTTP status and a `problem` it wrote itself for that status, never text from the server.
- **401:** the API key is missing, wrong, expired, or revoked. With your own account, create a new one and save it with `setup`. If you used to set `ASR_API_KEY`, see [Authentication](#authentication): the helper no longer reads it. With a reviewer test key, contact the maintainer who gave it to you, and never use a personal key instead.
- **`evaluation_limit_reached` (409):** this scan's answers were already evaluated as many times as a scan allows. Start a new scan; it uses one from your allowance.
- **`invalid_scan_token`:** the scan is older than 1 hour, or its token does not match your account, platform, or bundle ID. Start a new scan.
- **`invalid_response`:** the API's reply was not in the expected shape, so the helper showed nothing from it and the scan stopped. Update the skills and try again.
- **403 when scanning:** you have reached the app or monthly scan limit described under [Scan allowance](#scan-allowance).
- **429:** you have hit a rate limit. Wait a minute and retry.
- **Notes helper exit 6 (unsafe path):** a file or folder is a link, belongs to another user, or can be changed by other users, including its group. Nothing was written. Fix the path the message names, for example with `chmod go-w <folder>`.
- **Notes helper exit 7:** an answer or draft looks like it holds a password or secret. Nothing was written. Reword it without sign-in details.
- **Unsupported or wrong project type:** check [Supported projects](#supported-projects) and tell your agent the right platform before the scan starts.

## Privacy, terms, and support

- [Privacy policy](https://appstorereject.com/privacy)
- [Terms of service](https://appstorereject.com/terms)
- Questions and bugs: [GitHub issues](https://github.com/nickgdwn/appstorereject-skills/issues). Issues are public, so leave out API keys, test logins, and private code.
- Private or security concerns: hello@goappsgo.co (App Store Reject is operated by Go Apps Go, LLC)

## Requirements

- Node.js. The scanner's helper scripts run with `node`, however you install the skills; no minimum version has been tested for them
- Node.js 22.20 or newer for the `skills` installer (the requirement declared by `skills` 1.11.0)
- Node.js for the API helper in every skill. Without it, lookups, scans, and outcome reports do not run
- macOS, Linux, or WSL, with `bash`, `find`, and `grep`

## Limitations

- A scan covers only its questions and App Store Reject's checks. No findings does not mean Apple or Google will approve your app.
- A scan with checks that could not be settled is incomplete, and is never a clean result. The report counts them but does not say which they are.
- Your AI agent answers the questions, so expect false positives and misses. Answers it cannot support with evidence are sent as `unknown`, and a check they leave open is reported as unsettled. Review every finding and proposed change.
- Several guides can share a guideline code, and a code lookup returns only one of them. Search by the wording of your rejection, then confirm the match.
- Search covers Apple unless you pass `store=google`.
- Guides and appeal drafts are starting points. Check them against the current Apple or Google guideline text.

## Contributing

```bash
./scripts/validate-skills.sh
node --test tests/*.test.js
claude plugin validate .
```

Merging to `main` releases the skills. Read [RELEASING.md](RELEASING.md) first.

## License

MIT
