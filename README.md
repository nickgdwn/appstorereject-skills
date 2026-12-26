# App Store Reject — Agent Skills

[Agent Skills](https://agentskills.io) for preventing and resolving App Store and Google Play rejections. They work with coding agents that can read files and run shell commands, such as Claude Code, Cursor, GitHub Copilot, and Gemini CLI. App Store Reject isn't affiliated with, endorsed by, or sponsored by Apple or Google.

## Set up with your agent

Paste this into your agent in your app's project folder.

> Set up App Store Reject for this project. Check what's already installed. If the `appstorereject-setup` skill is missing, show me `npx skills@1.11.0 add nickgdwn/appstorereject-skills --skill appstorereject-setup` and wait for my OK before you run it. Use that skill to confirm the platform and app ID I'm releasing. I'll sign in from my own terminal, so never ask for a key. Before the first scan, show me what it will send and wait for my OK. Then report what needs attention and what you couldn't check. Don't connect a store account or change the app's code.

If the skill is already installed, or your agent had to restart to load it, this is enough.

> Set up App Store Reject for this project.

## Install it yourself

```bash
# All skills (recommended)
npx skills@1.11.0 add nickgdwn/appstorereject-skills

# One skill
npx skills@1.11.0 add nickgdwn/appstorereject-skills --skill appstorereject-scan
```

In Claude Code, you can install them all as a plugin instead. Run these one at a time.

```
/plugin marketplace add nickgdwn/appstorereject-skills
/plugin install appstorereject@appstorereject-skills
```

Search, scans, screen reviews, detailed guide lookups, and outcome reports also need the [`appstorereject` CLI](https://www.npmjs.com/package/appstorereject). Version 3.0.0 of these skills needs CLI 0.2.0 or newer. Install 0.2.0 and check what it supports.

```bash
npm install -g appstorereject@0.2.0
appstorereject --version
appstorereject agent --help
```

If the last command doesn't list `start`, `evaluate`, `batch`, `detail`, `complete`, and `report`, your release doesn't support them yet. Version 0.1.0 prints its general help instead. The skills check for this and stop before starting a scan.

### Updating

Update the CLI and the skills together, because a scan stops before it starts if they don't match App Store Reject's current questions. Install the CLI version this README names, then run the `add` command again. For the Claude Code plugin, run these in your shell and restart Claude Code.

```bash
claude plugin marketplace update appstorereject-skills
claude plugin update appstorereject@appstorereject-skills
```

Start a new agent session afterward.

## Skills

| Skill | Use it to | Account |
|---|---|---|
| `appstorereject` | Search guides and find the right skill | No |
| `appstorereject-setup` | Check the CLI, confirm the release target, and sign in privately | Optional |
| `appstorereject-scan` | Check your code for common rejection risks before you submit | Yes |
| `appstorereject-resolve` | Match a rejection to a guide, plan a fix, or draft an appeal | Only to report an outcome |
| `appstorereject-ui-review` | Review iOS screenshots of paywalls, permissions, onboarding, and account deletion | Yes |
| `appstorereject-record` | Prepare a shot list, rehearsal, and walkthrough for an App Review recording | No |

## Sign in

Create a key at [appstorereject.com/settings/api-keys](https://appstorereject.com/settings/api-keys), then run this in your own terminal and enter the key at the hidden prompt.

```bash
appstorereject login
```

To check which account is active, run `appstorereject whoami` in the same terminal. It shows your name and email, so keep the output out of your agent's chat. Your agent only needs to know whether the account is right.

### Secure storage

The CLI saves your key in Keychain on macOS, Credential Manager on Windows, or a Secret Service such as GNOME Keyring or KWallet on Linux. **Scans need that storage to work, even over WSL or SSH.** A scan runs across several commands, and the CLI keeps its session there.

That session is temporary. It holds the scan's token, app ID, platform, expiry time, and number of unsettled checks, plus one-way fingerprints of your key and the findings. It never holds your answers or the findings themselves. A scan works for one hour. The CLI removes a session when you save its results or use it after it expires. Starting another scan removes only the sessions that have expired, so open ones stay. Running `appstorereject logout` removes them all. Until one of those happens, an expired session can stay in secure storage. If your system refuses to delete a session, the CLI tries again when you sign out, or when you start a scan after that session expires.

If secure storage isn't available, `login` stops and shows you how to set a temporary `ASR_API_KEY` for that terminal session. A temporary key can work for account checks, guide lookups, and screen reviews. By itself, it can't run a scan, and the CLI stops before using one. Programs you start from that terminal can read the key, including your agent.

### Keep your key private

Don't paste a key into a chat with your agent. The skills tell your agent never to ask for a key, read it, or put it in a command. The CLI handles sign-in and requests.

This keeps your key out of prompts and transcripts. It isn't a hard barrier. Programs that run as you, including your agent, may be able to reach the same files and secure storage.

**Updating from 2.0?** Your key was saved in a plain text file. The skills no longer read it. Update the CLI and every copy of the skills first, then run `appstorereject auth migrate` in your own terminal. It moves the key to secure storage, and removes the old copy only after it checks the new one.

**Updating from 1.0?** Older scan and resolve skills told your agent to read the key and use it in commands, so it may be in saved transcripts. Create a new key and revoke the old one.

## What is free

Searching and reading guides needs no account, and the skills never send your key with them.

A free account allows **3 apps** and **12 scans per calendar month** (UTC). The app limit doesn't reset. A scan counts as soon as it starts, even if you stop before the end, and iOS and Android are separate scans. You have an hour to finish each one.

## How a scan works

Your agent answers a fixed list of yes or no questions by reading your code. The questions are in [`inventory.json`](skills/appstorereject-scan/references/inventory.json), so you can read them first. App Store Reject matches the answers to its checks and returns only a check ID, guideline, risk level, and guide for each finding. The checks stay on its servers, and your agent never downloads rules or instructions to follow.

Before a scan starts, the CLI compares a fingerprint of the questions with App Store Reject's. If they differ, it stops and no scan is used.

## What gets sent

Your source files aren't uploaded to App Store Reject. Your agent reads them, so if it uses a cloud model, what it reads goes to that provider.

| When | What App Store Reject receives |
|---|---|
| You search or open a guide | Your keywords, guideline codes, or guide names |
| You start a scan, after you say yes | App ID, platform, and first submission or update. Just before that, the CLI downloads the question fingerprint and compares it on your computer, without sending your key or anything about your project |
| You send your answers, after you say yes | Your framework, and `yes`, `no`, or `unknown` for each question. You can change any answer to `unknown` first |
| You save the results, after you say yes | App ID, platform, framework, each finding's guideline, check, and risk level, and how many checks weren't settled, even when it's 0. Nothing your agent wrote. If the latest evaluation has a different number than the one you approved, nothing is sent |
| You report an outcome, after you say yes | App ID, platform, guideline, guide, and how it ended. A resolved or appealed report can raise that guide's public sighting count |
| You review screenshots | Nothing about your screens. The CLI only downloads the checks |

None of this needs access to App Store Connect or Play Console. With a reviewer test account, reports are simulated and nothing is recorded.

Each approval is tied to the exact preview you saw. It can't prove that you were the one who approved it, so read what your agent shows you. App Store Reject also records usage analytics for saved scans and outcome reports, linked to your account. See the [privacy policy](https://appstorereject.com/privacy).

## Supported projects

- Native iOS and native Android
- React Native CLI
- Expo, including projects with an `ios/` or `android/` folder (bare workflow or prebuild)

Flutter isn't supported. If your Expo project targets both stores, each platform is a separate scan with its own app ID. Projects that use `app.config.js` or `app.config.ts` can report the wrong ID, so confirm it before you start.

## What a scan can't tell you

- An incomplete scan is never shown as a pass. The report counts the checks it couldn't settle, but it doesn't say which they are.
- If a scan settled only some checks, you can still choose to save its partial findings. Your agent shows both counts and asks separately. Your dashboard then shows how many checks weren't settled, but not which ones, or how many were settled. App Store Reject stores that number with your scan history and shows it when you're signed in, not on public pages. A scan that failed or settled nothing is never saved.
- A finished scan with no findings doesn't guarantee approval.
- Your agent answers the questions, so expect some false positives and misses. Review every finding and proposed change.
- Several guides can share a guideline code. Confirm that a guide matches your rejection's wording.

## Reviewer sign-ins

For an iOS first submission, the scan can prepare App Review notes. It asks first, then saves your answers in `.appstorereject/` in your project. It records whether a reviewer needs to sign in, but never the user name or password. Enter those in App Store Connect → App Review Information → Sign-In Information.

**Older versions saved that sign-in in plain text.** The skills no longer print it, and they won't delete it for you. Check `.appstorereject/memory.md`, `memory.md.bak`, and `memory.md.broken`, remove the sign-in, and change the demo account's password if the files were committed or synced.

The scan and outcome reports also use a private temporary folder outside your project. The last step deletes it. If a scan stops early, you can delete the `asr-agent-` folder in your system's temp folder yourself.

## If something goes wrong

| You see | What to do |
|---|---|
| `cli_missing` or `cli_unsupported` | Install CLI 0.2.0 with `npm install -g appstorereject@0.2.0` |
| `storage_unavailable` | Unlock or set up [secure storage](#secure-storage). A temporary key can't run a scan by itself |
| `inventory_mismatch` | Update the CLI and the skills. No scan was used |
| `key_rejected` | Create a new key and run `appstorereject login`. With a reviewer test key, contact the maintainer who gave it to you, and never use a personal key instead |
| `evaluation_limit_reached` | This scan has used its three evaluations. A new one uses another scan |
| `invalid_response` | Nothing from the reply was used. Update the CLI and the skills, then try again |
| Notes helper exit 6 | A file or folder is a link, or other users can change it. Fix the path it names |
| Notes helper exit 7 | An answer looks like it holds a sign-in or secret. Nothing was saved. Reword it |

## Requirements

- Node.js 20 or newer. The `skills` installer needs 22.20 or newer
- macOS, Linux, or WSL, with `grep` and `find`

## Contributing

These checks run offline with made-up data.

```bash
./scripts/validate-skills.sh
node --test tests/*.test.js
claude plugin validate .
```

Merging to `main` releases the skills. Read [RELEASING.md](RELEASING.md) first.

Each skill installs on its own, so `scripts/asr-cli.js` is copied into every skill that uses it, and `detect-platform.js` into two. Change every copy together. The tests fail if they differ.

## Help

- Questions and bugs go in [GitHub issues](https://github.com/nickgdwn/appstorereject-skills/issues). Issues are public, so leave out API keys, test logins, and private code.
- For private or security concerns, email hello@goappsgo.co. App Store Reject is operated by Go Apps Go, LLC.
- [Privacy policy](https://appstorereject.com/privacy) and [terms of service](https://appstorereject.com/terms)

## License

MIT
