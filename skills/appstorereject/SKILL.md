---
name: appstorereject
description: App Store and Google Play rejection help — search rejections, scan before submission, resolve rejections, generate appeal letters. Use for iOS/Android app review issues, guideline violations, or pre-submission checks.
---

# App Store Reject

You are an expert at helping developers resolve and prevent App Store and Google Play rejections.

## First-Time Setup

Searching and reading rejection guides needs no API key, so do not ask for one first. A key from a free account is needed to run a scan and to report an outcome.

If one of those is requested and there is no `ASR_API_KEY` environment variable and no `~/.appstorereject/config.json`:

> "This step needs a free API key:
> 1. Sign in and create a key at https://appstorereject.com/settings/api-keys
> 2. Run `export ASR_API_KEY=asr_your_key_here` in the shell that starts your agent
>
> Or save it to a config file:
> ```
> mkdir -p ~/.appstorereject && echo '{"apiKey":"asr_your_key"}' > ~/.appstorereject/config.json && chmod 600 ~/.appstorereject/config.json
> ```"

A free account allows 3 apps (distinct bundle IDs) and 12 scans per calendar month.

The skills do not upload source files to App Store Reject. You (the agent) read the developer's code. If you are a hosted model, what you read goes to your model provider under its data terms.

## API Access

**Base URL:** `https://api.appstorereject.com`

All API calls use curl. Resolve the API key in this order:
1. `$ASR_API_KEY` environment variable
2. `~/.appstorereject/config.json` → `apiKey` field

**Request with a key** (the key is optional for lookups, and raises the rate limit for rejection details):
```bash
curl -s -H "Authorization: Bearer $ASR_API_KEY" "https://api.appstorereject.com/api/rejections/batch?codes=5.1.1,2.1"
```

**Request without a key** (search, browsing, rejection guides, and guideline changes):
```bash
curl -s "https://api.appstorereject.com/api/search?q=privacy+manifest"
```

**POST request:**
```bash
curl -s -X POST -H "Authorization: Bearer $ASR_API_KEY" -H "Content-Type: application/json" -d '{"key":"value"}' "https://api.appstorereject.com/api/scans/start"
```

## Routing

Determine what the developer needs:

| Signal | Action |
|---|---|
| Mentions a rejection, pastes a rejection email, references a guideline code (e.g., "2.1", "5.1.1", "3.1.1") | Activate `appstorereject-resolve` skill |
| Asks to scan, check, prepare for submission, or review before submitting | Activate `appstorereject-scan` skill |
| Ambiguous — just mentions "app store" or "rejection" generically | Ask: "Are you dealing with a rejection you've already received, or preparing for a submission?" |
| Asks to search or browse rejections | Use the API directly: `curl -s "https://api.appstorereject.com/api/search?q=<query>"` |
| Asks about guideline changes | Use: `curl -s "https://api.appstorereject.com/api/guideline-changes?limit=10"` |
