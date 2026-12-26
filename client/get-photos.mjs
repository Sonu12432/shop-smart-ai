// Run from the client folder:  node get-photos.mjs
// Downloads up to 3 candidate photos per product into photos-raw/ (Node 20+).
import fs from 'node:fs';
import { products } from '../server/src/seed/products.js';

const headers = { 'User-Agent': 'ShopSmartDemo/1.0 (https://github.com/Sonu12432/shop-smart-ai)' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clean = (s) => s.replace(/\(.*?\)/g, '').replace(/\b\d+(g|L|mm|W)\b/g, '').trim();

async function get(url) {
  await sleep(1500); // be polite to free services
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
}

async function fromOpenLibrary(p) {
  const q = new URLSearchParams({ title: clean(p.name), limit: '1', fields: 'key,cover_i' });
  const { docs } = await (await get(`https://openlibrary.org/search.json?${q}`)).json();
  if (!docs[0]?.cover_i) return [];
  return [{
    url: `https://covers.openlibrary.org/b/id/${docs[0].cover_i}-L.jpg`,
    source: `https://openlibrary.org${docs[0].key}`, author: 'Open Library', license: 'Book cover',
  }];
}

async function fromCommons(p) {
  const q = new URLSearchParams({
    action: 'query', format: 'json', generator: 'search', gsrnamespace: '6', gsrlimit: '3',
    gsrsearch: `${clean(p.name)} filetype:bitmap`,
    prop: 'imageinfo', iiprop: 'url|extmetadata', iiurlwidth: '960',
  });
  const data = await (await get(`https://commons.wikimedia.org/w/api.php?${q}`)).json();
  if (data.error) throw new Error(data.error.info || data.error.code);
  return Object.values(data.query?.pages || {})
    .sort((a, b) => a.index - b.index)
    .map((page) => {
      const i = page.imageinfo[0];
      const m = i.extmetadata || {};
      return {
        url: i.thumburl || i.url,
        source: i.descriptionurl,
        author: (m.Artist?.value || 'Unknown').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(),
        license: m.LicenseShortName?.value || 'See source',
      };
    });
}

async function fromOpenFoodFacts(p) {
  if (p.category !== 'Groceries') return [];
  const q = new URLSearchParams({ search_terms: clean(p.name), json: '1', page_size: '3', fields: 'url,image_front_url' });
  const data = await (await get(`https://world.openfoodfacts.org/cgi/search.pl?${q}`)).json();
  return (data.products || []).filter((x) => x.image_front_url).map((x) => ({
    url: x.image_front_url, source: x.url, author: 'Open Food Facts contributors', license: 'CC BY-SA',
  }));
}

async function fromOpenverse(p) {
  const q = new URLSearchParams({ q: clean(p.name), page_size: '3', license_type: 'commercial,modification' });
  await sleep(2000); // anonymous use is rate limited
  const data = await (await get(`https://api.openverse.org/v1/images/?${q}`)).json();
  return (data.results || []).map((x) => ({
    url: x.url, source: x.foreign_landing_url, author: x.creator || 'Unknown',
    license: `${x.license} ${x.license_version || ''}`.trim(),
  }));
}

fs.mkdirSync('photos-raw', { recursive: true });
const creditsFile = 'photos-raw/credits.json';
const credits = fs.existsSync(creditsFile) ? JSON.parse(fs.readFileSync(creditsFile, 'utf8')) : {};
const used = new Set(Object.values(credits).map((c) => c.url)); // no photo is shared between products
const missing = [];

for (const p of products) {
  if (Object.keys(credits).some((k) => k.startsWith(p.productId + '-'))) continue; // already done
  const sources = p.category === 'Books' ? [fromOpenLibrary] : [fromOpenFoodFacts, fromCommons, fromOpenverse];
  let n = 0;
  for (const search of sources) {
    try {
      for (const photo of await search(p)) {
        if (used.has(photo.url)) continue;
        try {
          const bytes = Buffer.from(await (await get(photo.url)).arrayBuffer());
          const name = `${p.productId}-${n + 1}`;
          fs.writeFileSync(`photos-raw/${name}.jpg`, bytes);
          credits[name] = { product: p.name, ...photo };
          used.add(photo.url);
          n++;
        } catch (err) {
          console.log(`  download failed: ${err.message}`);
        }
      }
    } catch (err) {
      console.log(`  ${search.name}: ${err.message}`);
    }
    if (n) break; // stop at the first source that has photos
  }
  console.log(`${p.productId} ${p.name}: ${n} photo(s)`);
  if (!n) missing.push(`${p.productId} ${p.name}`);
  fs.writeFileSync(creditsFile, JSON.stringify(credits, null, 2));
}
console.log(`\nNo photo for ${missing.length} product(s):\n${missing.join('\n')}`);