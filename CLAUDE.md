# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
node scraper.js          # runs the demo block at the bottom of scraper.js (scrapes + writes to tiki.db)
npm install              # installs node-fetch, better-sqlite3, p-limit
```

There is no test suite, linter, or build step — this is a single-file ESM script (`"type": "module"` in package.json) that relies on top-level await.

## Architecture

Everything lives in [scraper.js](scraper.js), organized in four layers from top to bottom:

1. **HTTP helper** — `apiGet(path, params)` prepends `API_BASE` (`https://tiki.vn/api`), drops null/undefined params from the query string, and logs each URL. All requests share the `HEADERS` constant.
2. **Endpoint wrappers** (one per Tiki route) — `searchListings`, `getProduct`, `getReviews`, `getCategories`, `getSeller`. Each returns raw JSON. They are exported so the file can be imported as a module, but importing it will also execute the demo block at the bottom.
3. **SQLite layer** — `openDb(path)` creates/opens the DB, sets `journal_mode = WAL`, and runs `CREATE TABLE IF NOT EXISTS` for all 5 tables. `makeStatements(db)` returns prepared UPSERT statements (each table has `ON CONFLICT … DO UPDATE`, so reruns refresh rows instead of duplicating).
4. **Higher-level scrapers** — `scrapeKeyword`, `scrapeProductFull`, `scrapeCategoryTree` take a `db` handle, fan out across pages/nested categories, and batch-insert inside `db.transaction(…)`.

The bottom of the file is a demo block that runs at import/execute time: opens `tiki.db`, scrapes keyword "iphone" under category 1789, then pulls full detail for the first listing + a depth-1 category tree. Editing this block is the usual way to change what gets scraped.

### DB schema (5 tables in `tiki.db`)

- `listings` — composite PK `(keyword, product_id)`. One row per (search, product) pair. Fields like `seller_id` / `seller_name` are `NULL` because the listing endpoint doesn't return them.
- `products` — PK `id`. Extracted columns + full `raw` JSON blob.
- `reviews` — PK `id`, indexed on `product_id`. Has `raw` JSON.
- `sellers` — PK `id`. Has `raw` JSON. Populated from the widget response's nested `data.seller`.
- `categories` — PK `id`, indexed on `parent_id`. Has `raw` JSON.

All tables have a `scraped_at` ISO timestamp and a `raw` TEXT column (except `listings`, which is fully flattened).

## Non-obvious constraints

- **Tiki rejects requests without `User-Agent` + `Referer: https://tiki.vn/`.** Don't strip or change the `HEADERS` constant — responses become 403 or HTML blocks.
- **The `sleep(min, max)` jitter between requests is deliberate rate-limiting.** Removing it or shrinking it below a few hundred ms gets the IP throttled. The pattern is: 500–1500ms between normal calls, 5–10s after a failure.
- **`getSeller` uses `/shopping/v2/widgets/seller`, not `/v2/widget/seller`.** The path documented in older references returns 404 on current Tiki; the real widget endpoint has nested response shape `{ data: { seller: {...} } }`. Preserve this when touching the seller code.
- **WAL mode matters for external tools.** `tiki.db` ships with `tiki.db-wal` and `tiki.db-shm` sidecars while a connection is open. Never delete them manually, and when copying/backing up the DB, copy all three together. DBeaver and other clients should point at `tiki.db` only — the sidecars are found automatically.
- **Reruns upsert, not append.** All `INSERT` statements use `ON CONFLICT DO UPDATE`, so re-running the scraper refreshes existing rows' `scraped_at` and updated fields. If you want historical snapshots, you'd need to change the schema — the current design keeps only the latest.
- **`scrapeCategoryTree` recurses via `is_leaf`.** Increasing `maxDepth` without care can trigger hundreds of requests — the default demo uses `maxDepth: 1` and already fires ~27 calls.
