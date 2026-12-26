<!--
This file is managed by appstorereject-scan. The skill won't overwrite your
edits, but the canonical version lives in the skill repo. Delete this file
to get the latest version on your next scan.
-->

# .appstorereject/

This directory is managed by the [App Store Reject](https://appstorereject.com) scan skill (`appstorereject-scan`).

## Files

- `memory.md` — your answers for the App Store Connect review notes (app purpose, external services, regional differences, regulated industry, screen recording), and whether a reviewer needs to sign in.
- `README.md` — this file.

## Sign-in details are never saved here

The skill never asks for, saves, or prints a reviewer's user name or password. It only records whether sign-in is required (`login-required` or `no-login-required`). Enter the demo account in App Store Connect → App Review Information → Sign-In Information, not in the notes.

## Safety

- The skill adds this directory to `.gitignore`, so Git skips it unless a file in it is already tracked. Check with `git ls-files .appstorereject`.
- These answers are not sent to App Store Reject, but your AI agent reads them.
- File permissions are `600` (owner read/write only) and the folder is `700`.
- The skill refuses to read or write through links in this folder, and never replaces a file it did not expect.

## Removing a saved sign-in from an older version

Older versions of the skill saved the reviewer sign-in in `memory.md`. The skill no longer prints it, but it does not delete it for you, so nothing is lost without your say. To remove it:

1. If you still need the sign-in, copy it into your password manager or straight into App Store Connect → Sign-In Information.
2. Open `memory.md` in an editor. Under `items:` → `testCredentials:`, set `value:` to `"login-required"` (or `"no-login-required"`) and `status:` to `confirmed`.
3. In the same file, delete everything below the second `---` line. That's a draft an older version saved, and it can hold the sign-in too. Check the other answers for it as well.
4. Delete `memory.md.bak` and `memory.md.broken` in this folder if they exist; they are older copies.
5. If `git ls-files .appstorereject` lists anything, the file was committed: remove it with `git rm --cached`, and change the demo account's password, since it is in your Git history.

## Editing

You can edit `memory.md` by hand. The skill preserves your edits (well-formed YAML in the frontmatter) on the next scan. Notes drafts aren't saved in this folder. The skill makes a new one from your answers when you ask.

## Removing

Delete the directory entirely. The skill will re-create it on your next scan and re-prompt for the answers.
