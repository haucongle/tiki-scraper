# tiki-scraper

Scrapes product listings, details, reviews, sellers, and category trees from Tiki's public web API into a local SQLite database.

## Quick start

```bash
npm install
node scraper.js
```

This runs the demo at the bottom of [scraper.js](scraper.js):
1. Searches `iphone` under category `1789` (2 pages).
2. Pulls full detail + 2 pages of reviews + seller info for the first listing.
3. Walks the category tree from `parent_id=2` to depth 1.
4. Writes everything to `tiki.db`.

Output:
```
DB counts: { listings: 8, products: 1, reviews: 20, sellers: 1, categories: 234 }
```

## Endpoints covered

| Function | Tiki route |
|---|---|
| `searchListings(keyword, page, opts)` | `GET /personalish/v1/blocks/listings` |
| `getProduct(productId, {spid})` | `GET /v2/products/{id}` |
| `getReviews(productId, opts)` | `GET /v2/reviews` |
| `getCategories({parentId})` | `GET /v2/categories` |
| `getSeller(sellerId)` | `GET /shopping/v2/widgets/seller` |

All endpoint wrappers are exported from [scraper.js](scraper.js), so you can also `import` it as a module. The demo block at the bottom will run on import — comment it out if you only want the wrappers.

## Database

`tiki.db` is a SQLite file in WAL mode with 5 tables:

| Table | Key | Notes |
|---|---|---|
| `listings` | `(keyword, product_id)` | one row per (search, product) |
| `products` | `id` | extracted columns + full `raw` JSON |
| `reviews` | `id` | indexed on `product_id` |
| `sellers` | `id` | populated from `data.seller` nested in the widget response |
| `categories` | `id` | indexed on `parent_id` |

All `INSERT` statements use `ON CONFLICT DO UPDATE` — reruns refresh existing rows rather than duplicating.

### Connecting with DBeaver (or any SQLite client)

Point the client at `tiki.db`. The `tiki.db-wal` and `tiki.db-shm` sidecar files are SQLite's write-ahead log and shared memory index — leave them alone, SQLite manages them automatically. When copying the database, copy all three files together.

Close the scraper before opening the DB in a GUI to avoid stale reads.

## Customizing a scrape

Edit the demo block at the bottom of [scraper.js](scraper.js):

```js
const keyword = 'iphone';
await scrapeKeyword(db, keyword, 2, { category: 1789, sort: 'default' });
```

Or import the scrapers:

```js
import { openDb, scrapeKeyword, scrapeProductFull, scrapeCategoryTree } from './scraper.js';

const db = openDb('tiki.db');
await scrapeKeyword(db, 'macbook', 5, { sort: 'top_seller' });
await scrapeCategoryTree(db, 2, { maxDepth: 2 });
db.close();
```

## Notes

- Tiki rejects requests without a browser-like `User-Agent` and `Referer: https://tiki.vn/`. Both are set in `HEADERS` — don't strip them.
- The scrapers jitter-sleep 500–1500ms between calls (and 5–10s after failures) to avoid rate limits. Don't remove the delays.
- `getSeller` uses `/shopping/v2/widgets/seller`. The commonly-cited `/v2/widget/seller` path returns 404 on current Tiki.

## License

ISC — see [LICENSE](LICENSE).
