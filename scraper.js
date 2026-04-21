import fetch from 'node-fetch';
import Database from 'better-sqlite3';

const API_BASE = 'https://tiki.vn/api';

// Headers này bắt buộc — Tiki check Referer + User-Agent
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Accept': 'application/json, text/plain, */*',
  'Accept-Language': 'vi,en-US;q=0.9,en;q=0.8',
  'Referer': 'https://tiki.vn/',
  'x-guest-token': '',
};

function sleep(min, max) {
  const ms = min + Math.random() * (max - min);
  return new Promise(r => setTimeout(r, ms));
}

async function apiGet(path, params = {}) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  }
  const url = `${API_BASE}${path}${qs.toString() ? `?${qs}` : ''}`;
  console.log('→', url);

  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) {
    const body = await res.text();
    console.error('Response body:', body.slice(0, 500));
    throw new Error(`HTTP ${res.status} at ${path}`);
  }
  return res.json();
}

// ===== Endpoints =====

export async function searchListings(keyword, page = 1, {
  category,
  sort = 'default',
  limit = 40,
  aggregations = 2,
} = {}) {
  return apiGet('/personalish/v1/blocks/listings', {
    limit, page, q: keyword, category, sort, aggregations,
  });
}

export async function getProduct(productId, { spid, platform = 'web' } = {}) {
  return apiGet(`/v2/products/${productId}`, { platform, spid });
}

export async function getReviews(productId, {
  page = 1,
  limit = 10,
  include = 'comments,contribute_info,attribute_vote_summary',
  spid,
  seller_id,
} = {}) {
  return apiGet('/v2/reviews', {
    product_id: productId, limit, page, include, spid, seller_id,
  });
}

export async function getCategories({ parentId = 2, include = 'children' } = {}) {
  return apiGet('/v2/categories', { include, parent_id: parentId });
}

export async function getSeller(sellerId) {
  // Note: spec said /v2/widget/seller nhưng path đó 404 — endpoint thật là /shopping/v2/widgets/seller
  return apiGet('/shopping/v2/widgets/seller', { seller_id: sellerId });
}

// ===== SQLite storage =====

export function openDb(path = 'tiki.db') {
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS listings (
      keyword TEXT NOT NULL,
      product_id INTEGER NOT NULL,
      spid INTEGER,
      page INTEGER,
      sku TEXT,
      name TEXT,
      url_path TEXT,
      price INTEGER,
      original_price INTEGER,
      discount_rate INTEGER,
      rating_average REAL,
      review_count INTEGER,
      quantity_sold INTEGER,
      brand_name TEXT,
      seller_id INTEGER,
      seller_name TEXT,
      thumbnail TEXT,
      scraped_at TEXT NOT NULL,
      PRIMARY KEY (keyword, product_id)
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY,
      spid INTEGER,
      name TEXT,
      short_description TEXT,
      price INTEGER,
      original_price INTEGER,
      discount_rate INTEGER,
      rating_average REAL,
      review_count INTEGER,
      quantity_sold INTEGER,
      brand_id INTEGER,
      brand_name TEXT,
      seller_id INTEGER,
      seller_name TEXT,
      category_id INTEGER,
      category_name TEXT,
      url_path TEXT,
      raw TEXT NOT NULL,
      scraped_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY,
      product_id INTEGER NOT NULL,
      rating INTEGER,
      title TEXT,
      content TEXT,
      created_by_name TEXT,
      thank_count INTEGER,
      created_at INTEGER,
      raw TEXT NOT NULL,
      scraped_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_reviews_product ON reviews(product_id);

    CREATE TABLE IF NOT EXISTS sellers (
      id INTEGER PRIMARY KEY,
      name TEXT,
      store_id INTEGER,
      avg_rating_point REAL,
      review_count INTEGER,
      days_since_joined INTEGER,
      is_official INTEGER,
      icon TEXT,
      raw TEXT NOT NULL,
      scraped_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY,
      parent_id INTEGER,
      name TEXT,
      url_path TEXT,
      is_leaf INTEGER,
      raw TEXT NOT NULL,
      scraped_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_categories_parent ON categories(parent_id);
  `);

  return db;
}

const now = () => new Date().toISOString();

function makeStatements(db) {
  return {
    listing: db.prepare(`
      INSERT INTO listings (
        keyword, product_id, spid, page, sku, name, url_path,
        price, original_price, discount_rate,
        rating_average, review_count, quantity_sold,
        brand_name, seller_id, seller_name, thumbnail, scraped_at
      ) VALUES (
        @keyword, @product_id, @spid, @page, @sku, @name, @url_path,
        @price, @original_price, @discount_rate,
        @rating_average, @review_count, @quantity_sold,
        @brand_name, @seller_id, @seller_name, @thumbnail, @scraped_at
      )
      ON CONFLICT(keyword, product_id) DO UPDATE SET
        spid=excluded.spid, page=excluded.page, sku=excluded.sku, name=excluded.name,
        url_path=excluded.url_path, price=excluded.price, original_price=excluded.original_price,
        discount_rate=excluded.discount_rate, rating_average=excluded.rating_average,
        review_count=excluded.review_count, quantity_sold=excluded.quantity_sold,
        brand_name=excluded.brand_name, seller_id=excluded.seller_id,
        seller_name=excluded.seller_name, thumbnail=excluded.thumbnail,
        scraped_at=excluded.scraped_at
    `),
    product: db.prepare(`
      INSERT INTO products (
        id, spid, name, short_description, price, original_price, discount_rate,
        rating_average, review_count, quantity_sold,
        brand_id, brand_name, seller_id, seller_name,
        category_id, category_name, url_path, raw, scraped_at
      ) VALUES (
        @id, @spid, @name, @short_description, @price, @original_price, @discount_rate,
        @rating_average, @review_count, @quantity_sold,
        @brand_id, @brand_name, @seller_id, @seller_name,
        @category_id, @category_name, @url_path, @raw, @scraped_at
      )
      ON CONFLICT(id) DO UPDATE SET
        spid=excluded.spid, name=excluded.name, short_description=excluded.short_description,
        price=excluded.price, original_price=excluded.original_price,
        discount_rate=excluded.discount_rate, rating_average=excluded.rating_average,
        review_count=excluded.review_count, quantity_sold=excluded.quantity_sold,
        brand_id=excluded.brand_id, brand_name=excluded.brand_name,
        seller_id=excluded.seller_id, seller_name=excluded.seller_name,
        category_id=excluded.category_id, category_name=excluded.category_name,
        url_path=excluded.url_path, raw=excluded.raw, scraped_at=excluded.scraped_at
    `),
    review: db.prepare(`
      INSERT INTO reviews (
        id, product_id, rating, title, content,
        created_by_name, thank_count, created_at, raw, scraped_at
      ) VALUES (
        @id, @product_id, @rating, @title, @content,
        @created_by_name, @thank_count, @created_at, @raw, @scraped_at
      )
      ON CONFLICT(id) DO UPDATE SET
        rating=excluded.rating, title=excluded.title, content=excluded.content,
        thank_count=excluded.thank_count, raw=excluded.raw, scraped_at=excluded.scraped_at
    `),
    seller: db.prepare(`
      INSERT INTO sellers (
        id, name, store_id, avg_rating_point, review_count,
        days_since_joined, is_official, icon, raw, scraped_at
      ) VALUES (
        @id, @name, @store_id, @avg_rating_point, @review_count,
        @days_since_joined, @is_official, @icon, @raw, @scraped_at
      )
      ON CONFLICT(id) DO UPDATE SET
        name=excluded.name, store_id=excluded.store_id,
        avg_rating_point=excluded.avg_rating_point, review_count=excluded.review_count,
        days_since_joined=excluded.days_since_joined, is_official=excluded.is_official,
        icon=excluded.icon, raw=excluded.raw, scraped_at=excluded.scraped_at
    `),
    category: db.prepare(`
      INSERT INTO categories (id, parent_id, name, url_path, is_leaf, raw, scraped_at)
      VALUES (@id, @parent_id, @name, @url_path, @is_leaf, @raw, @scraped_at)
      ON CONFLICT(id) DO UPDATE SET
        parent_id=excluded.parent_id, name=excluded.name, url_path=excluded.url_path,
        is_leaf=excluded.is_leaf, raw=excluded.raw, scraped_at=excluded.scraped_at
    `),
  };
}

// ===== Higher-level scrapers (write to DB) =====

export async function scrapeKeyword(db, keyword, maxPages = 10, options = {}) {
  const stmts = makeStatements(db);
  const ts = now();
  let total = 0;

  for (let page = 1; page <= maxPages; page++) {
    try {
      const data = await searchListings(keyword, page, options);
      const items = data.data || [];

      if (items.length === 0) {
        console.log(`Page ${page}: hết data, dừng`);
        break;
      }

      const rows = items.map(item => ({
        keyword,
        product_id: item.id,
        spid: item.seller_product_id ?? null,
        page,
        sku: item.sku ?? null,
        name: item.name ?? null,
        url_path: item.url_path ?? null,
        price: item.price ?? null,
        original_price: item.original_price ?? null,
        discount_rate: item.discount_rate ?? null,
        rating_average: item.rating_average ?? null,
        review_count: item.review_count ?? null,
        quantity_sold: item.quantity_sold?.value ?? 0,
        brand_name: item.brand_name ?? null,
        seller_id: item.seller_id ?? null,
        seller_name: item.seller_name ?? null,
        thumbnail: item.thumbnail_url ?? null,
        scraped_at: ts,
      }));

      const insertMany = db.transaction(rs => rs.forEach(r => stmts.listing.run(r)));
      insertMany(rows);
      total += rows.length;
      console.log(`Page ${page}: +${rows.length} items (total: ${total})`);

      await sleep(800, 1500);
    } catch (err) {
      console.error(`Lỗi page ${page}:`, err.message);
      await sleep(5000, 10000);
    }
  }

  return total;
}

export async function scrapeProductFull(db, productId, { spid, sellerId, reviewPages = 1 } = {}) {
  const stmts = makeStatements(db);
  const ts = now();

  const product = await getProduct(productId, { spid });
  stmts.product.run({
    id: product.id,
    spid: spid ?? product.current_seller?.product_id ?? null,
    name: product.name ?? null,
    short_description: product.short_description ?? null,
    price: product.price ?? null,
    original_price: product.original_price ?? null,
    discount_rate: product.discount_rate ?? null,
    rating_average: product.rating_average ?? null,
    review_count: product.review_count ?? null,
    quantity_sold: product.all_time_quantity_sold ?? product.quantity_sold?.value ?? null,
    brand_id: product.brand?.id ?? null,
    brand_name: product.brand?.name ?? null,
    seller_id: product.current_seller?.id ?? null,
    seller_name: product.current_seller?.name ?? null,
    category_id: product.categories?.id ?? null,
    category_name: product.categories?.name ?? null,
    url_path: product.url_path ?? null,
    raw: JSON.stringify(product),
    scraped_at: ts,
  });
  await sleep(500, 1000);

  let reviewTotal = 0;
  for (let p = 1; p <= reviewPages; p++) {
    const r = await getReviews(productId, { page: p, spid, seller_id: sellerId });
    const batch = r.data || [];
    if (batch.length === 0) break;

    const rows = batch.map(rv => ({
      id: rv.id,
      product_id: productId,
      rating: rv.rating ?? null,
      title: rv.title ?? null,
      content: rv.content ?? null,
      created_by_name: rv.created_by?.full_name ?? rv.created_by?.name ?? null,
      thank_count: rv.thank_count ?? 0,
      created_at: rv.timeline?.review_created_date
        ? Math.floor(new Date(rv.timeline.review_created_date).getTime() / 1000)
        : rv.created_at ?? null,
      raw: JSON.stringify(rv),
      scraped_at: ts,
    }));
    const insertMany = db.transaction(rs => rs.forEach(r => stmts.review.run(r)));
    insertMany(rows);
    reviewTotal += rows.length;
    await sleep(500, 1000);
  }

  let seller = null;
  const sid = sellerId || product?.current_seller?.id;
  if (sid) {
    const resp = await getSeller(sid);
    seller = resp?.data?.seller ?? null;
    if (seller) {
      stmts.seller.run({
        id: seller.id,
        name: seller.name ?? null,
        store_id: seller.store_id ?? null,
        avg_rating_point: seller.avg_rating_point ?? null,
        review_count: seller.review_count ?? null,
        days_since_joined: seller.days_since_joined ?? null,
        is_official: seller.is_official ? 1 : 0,
        icon: seller.icon ?? null,
        raw: JSON.stringify(resp),
        scraped_at: ts,
      });
    }
    await sleep(500, 1000);
  }

  return { productId, reviews: reviewTotal, seller: seller?.id ?? null };
}

export async function scrapeCategoryTree(db, rootParentId = 2, { maxDepth = 3 } = {}) {
  const stmts = makeStatements(db);
  const ts = now();
  let count = 0;

  async function walk(parentId, depth) {
    if (depth > maxDepth) return;
    const resp = await getCategories({ parentId });
    const nodes = resp?.data ?? [];
    if (nodes.length === 0) return;

    const rows = nodes.map(n => ({
      id: n.id,
      parent_id: parentId,
      name: n.name ?? null,
      url_path: n.url_path ?? null,
      is_leaf: n.is_leaf ? 1 : 0,
      raw: JSON.stringify(n),
      scraped_at: ts,
    }));
    const insertMany = db.transaction(rs => rs.forEach(r => stmts.category.run(r)));
    insertMany(rows);
    count += rows.length;

    await sleep(300, 700);
    for (const n of nodes) {
      if (!n.is_leaf) await walk(n.id, depth + 1);
    }
  }

  await walk(rootParentId, 0);
  return count;
}

// ===== Demo run =====

const db = openDb('tiki.db');

const keyword = 'iphone';
const listingCount = await scrapeKeyword(db, keyword, 2, { category: 1789, sort: 'default' });
console.log(`Done listing! ${listingCount} sản phẩm đã lưu vào listings.`);

const first = db.prepare(
  `SELECT product_id, spid, seller_id, name FROM listings WHERE keyword = ? LIMIT 1`
).get(keyword);

if (first) {
  console.log(`\nFetching full info for "${first.name}" (id=${first.product_id}, spid=${first.spid})`);
  const res = await scrapeProductFull(db, first.product_id, {
    spid: first.spid,
    sellerId: first.seller_id,
    reviewPages: 2,
  });
  console.log(`Saved product ${res.productId} (+${res.reviews} reviews, seller=${res.seller})`);
}

console.log('\nScraping category tree (parent_id=2, depth<=1)...');
const catCount = await scrapeCategoryTree(db, 2, { maxDepth: 1 });
console.log(`Saved ${catCount} categories.`);

const counts = {
  listings: db.prepare('SELECT COUNT(*) AS n FROM listings').get().n,
  products: db.prepare('SELECT COUNT(*) AS n FROM products').get().n,
  reviews: db.prepare('SELECT COUNT(*) AS n FROM reviews').get().n,
  sellers: db.prepare('SELECT COUNT(*) AS n FROM sellers').get().n,
  categories: db.prepare('SELECT COUNT(*) AS n FROM categories').get().n,
};
console.log('\nDB counts:', counts);

db.close();
