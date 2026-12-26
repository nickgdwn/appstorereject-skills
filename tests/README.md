# Tests

Everything here runs offline with made-up data and a made-up `appstorereject` command.

```bash
node --test tests/*.test.js
```

## What changed in 3.0.0

Version 3.0.0 removes `asr-client.js`, the helper that read the API key from a plain text file and sent requests. The `appstorereject` CLI does both now. Tests for that helper were replaced as follows.

| 2.0.0 test file | Now |
|---|---|
| `credentials.test.js` | Removed. Key storage, hidden prompts, headers, and retries belong to the CLI and its own tests. Confirm codes, refused secrets, empty `context`, and hidden characters are covered in `asr-cli.test.js`. `docs.test.js` checks that no skill opens a connection, reads a saved key, or sends without a preview |
| `public-summaries.test.js` | Removed. The CLI prints search results. The skills save full guides as untrusted text, covered in `asr-cli.test.js` |
| `scan-evaluate.test.js` | Kept for the questions, guide map, finding formats, private folder, and project detection. Request and reply tests moved to `asr-cli.test.js` and `scan-flow.test.js` |
| `scan-flow.test.js` | Rewritten to run a scan through the CLI |
| `report-language.test.js` | Kept for report wording. Reviewer accounts and refused keys are covered in `asr-cli.test.js` and `package.test.js` |
| `notes-flow.test.js` | Kept. It runs the commands in `references/app-review-notes.md`. Drafts are no longer saved in the project |
| `docs.test.js` | Kept, without the old helper's wording and endpoint list. Version, allowance, and release checks are in `package.test.js` |
| `notes-memory-safety.test.js` | Kept and extended |
| `scan-process-safety.test.js` | Unchanged |

One rule changed on purpose. Project detection no longer uses an iOS bundle ID for Android, or the other way around. The tests check `targets` for each platform.
