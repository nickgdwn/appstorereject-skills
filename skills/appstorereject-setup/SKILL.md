---
name: appstorereject-setup
description: Use when a developer wants to set up, install, or sign in to App Store Reject for a project, asks whether setup is working, or another App Store Reject skill reports that the appstorereject CLI is missing or too old.
---

# Set up App Store Reject

Get one project ready for its first check. Setup changes no app code, connects no store, and starts no scan. Repeating it is safe: check each step first, and skip what's already done.

## Rules

- **Install nothing on your own.** Show the command, say what it does, and run it only if the developer tells you to.
- **Stay away from credentials.** Never ask for, read, print, or repeat a key, password, verification code, store key file, or account email. Don't open `~/.appstorereject/`, print environment variables, or use `curl` for App Store Reject.
- **Connect no store account.** Store connections aren't available through this skill, and every check here works without one.

## 1. Check the CLI

```bash
node {baseDir}/scripts/asr-cli.js check
```

This reads `appstorereject agent --help`. It sends nothing to App Store Reject.

| Result | Do this |
|---|---|
| `ok: true` | Continue |
| `cli_missing` | Confirm that the release is published, as shown below, then show the install command. Check again once they've installed it |
| `cli_unsupported` | Do the same. The command also updates an older CLI |

These skills need CLI 0.2.0 or newer. Before you show the install command, check that npm has it:

```bash
npm view appstorereject@0.2.0 version
```

- **It prints `0.2.0`:** show `npm install -g appstorereject@0.2.0` (Node.js 20 or newer). Keep the exact version.
- **It prints anything else, or fails:** say that you couldn't confirm the release is available, and stop setup here. Don't suggest another version, a local build, or a workaround. The developer can still use https://appstorereject.com, and `appstorereject-record` doesn't need the CLI.

If the check still fails after they install 0.2.0, show what's in `missing` and stop. Don't start a scan.

## 2. Confirm what's being released

```bash
node {baseDir}/scripts/detect-platform.js ./
```

`targets` lists the app IDs found for each platform. Show the framework and targets, then ask the developer to confirm the platform and its app ID.

- **Both platforms:** ask whether to check iOS, Android, or both. Each is a separate target and scan.
- **Expo:** iOS uses `ios.bundleIdentifier` and Android uses `android.package`. Confirm the one for each selected platform. Never use one for the other, even if they usually match.
- **More than one candidate, or none:** ask which app the release uses. Don't pick one. Leave out test, widget, and extension targets.
- **`notes`:** show them. `app.config.js` or `app.config.ts` can change what `app.json` says.
- **`framework: unknown`:** show `reason`. Scans don't support this project, but guides still work.

Read `{baseDir}/references/apple.md` for an iOS target and `{baseDir}/references/google.md` for an Android one.

## 3. Sign in privately

Searching guides needs no account. Scans do. If the developer wants to scan, ask them to run this in their own terminal, outside this chat:

```bash
appstorereject login
```

They can create a key at https://appstorereject.com/settings/api-keys and enter it at the hidden prompt. Never run `login` yourself. If an older version saved their key in a file, they can run `appstorereject auth migrate` there instead.

Scans need the system's secure storage: Keychain on macOS, Credential Manager on Windows, or a Secret Service such as GNOME Keyring on Linux. That includes WSL and SSH sessions. If it's locked or missing, the CLI explains how to use a temporary key for that terminal session. A temporary key can work for account checks and lookups, but it can't run a scan by itself. Mark scans unavailable until secure storage works, and never suggest saving the key in a file.

When they say they're done, ask them to run `appstorereject whoami` in the same private terminal and check that it shows the right account. It prints their name and email, so never run it yourself, and ask them not to paste the output. A yes or no is all you need. If it fails or shows the wrong account, ask them to run `appstorereject login` again. If they'd rather not sign in, carry on without scans.

## 4. Check the companion skills

| Skill | Use it to |
|---|---|
| `appstorereject-scan` | Check the project before a release |
| `appstorereject-resolve` | Work through a rejection |
| `appstorereject-ui-review` | Review iOS screenshots |
| `appstorereject-record` | Prepare a recording for App Review |

If one they want is missing, show `npx skills@1.11.0 add nickgdwn/appstorereject-skills --skill <name>`. They may need a new agent session to load it. After that, "Set up App Store Reject for this project." picks up here.

## 5. Finish

Report these five things:

1. **Target:** platform, app ID, and framework, confirmed by the developer
2. **CLI:** ready, or what's missing
3. **Account:** confirmed by the developer, not working, or skipped. Leave out the name and email
4. **Not checked:** say plainly that setup isn't a scan and nothing has been checked yet
5. **Next step:** offer a first scan with `appstorereject-scan`, which shows what it sends and asks before sending
