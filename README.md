# ShopSmart AI

**An AI shopping assistant with a retrieval-augmented policy helper.** Describe what you want in plain English and
the assistant filters and ranks a product catalog; ask a policy question and it answers from approved documents,
with citations. Built on React, Node/Express and **Supabase PostgreSQL with pgvector**, using Google Gemini for
language understanding and embeddings.

**Live demo:** https://smart-shop-ai.onrender.com/ (free hosting: after a period of inactivity the first load can take 30 to 60 seconds). Log in with `demo@shopsmart.com` / `demo1234`.

## Highlights

- **Natural-language shopping.** "A laptop under $1000 for Java and AI projects" becomes validated filters, a parameterised SQL query and a ranked list with a reason per pick. Follow-ups such as "only Lenovo" refine the previous search.
- **Policy Q&A with RAG.** Policy sections are embedded (`gemini-embedding-001`, 768 dimensions) and stored in pgvector. Retrieval combines Postgres full-text search with vector similarity; answers come with a confidence level and the source document, section and version.
- **Measured, not assumed.** Retrieval is evaluated on 41 labelled questions (see [Retrieval evaluation](#retrieval-evaluation)). Vector search found the right policy section first for 16 of 17 paraphrased questions, against 9 of 17 for the original keyword matcher.
- **Resilient LLM integration.** Retries with jittered backoff, fallback models, a shared time budget, server-side validation of every model output, and rule-based fallbacks, so the app keeps working when Gemini is slow or down.
- **Safe checkout.** Stock is reduced with a row-locked conditional `UPDATE` inside one transaction, so the last unit cannot be sold twice and a failed order changes nothing.
- **Migrated, not rewritten.** Originally built on MongoDB for a hackathon, then moved to PostgreSQL one commit at a time. The git history is the migration log.

## What it does

| Feature | Details |
|---|---|
| **Shopping assistant** | Intent extraction, filtering, scoring and sorting, a one-line reason per recommendation, multi-turn refinement. |
| **Policy Q&A** | Hybrid retrieval over policy sections, then an answer grounded in those passages. It says so, and flags a follow-up, when the documents do not cover the question. |
| **Shop** | Category tree, filters, sorting, pagination, compare, wishlist, cart, login (JWT), simulated checkout with membership-based delivery estimates. |

Demo data: 41 products in 6 categories, 11 policy sections, one demo user.

## How the AI works

**Shopping assistant**
1. Gemini turns the message into structured filters (category, budget, tags, brand, RAM, sort and so on). It is shown the real categories, brands and tags, and the server discards any value that is not in the catalog.
2. PostgreSQL filters, scores and sorts the products and returns only the top 24 rows plus the total match count. If nothing matches, soft requirements (brand, RAM, storage, rating) are relaxed one at a time and the user is told; the budget and product type are never relaxed.
3. A second Gemini call picks the best few and writes a reason for each, using only the retrieved candidates. The server drops any product ID that was not among them.

**Policy Q&A**
1. **Hybrid retrieval, entirely inside Postgres:** full-text search finds exact words; pgvector cosine similarity on Gemini embeddings finds the same meaning in other words ("money back" and "refund"). The two rankings are merged with Reciprocal Rank Fusion.
2. Gemini answers only from the retrieved passages and reports which ones it used.
3. A section is kept only if the keywords match it or its embedding is within `RAG_MAX_DISTANCE` of the question (see the calibration note below).

**Reliability.** The LLM is treated as an unreliable dependency: calls retry with jittered backoff, fall back to other models (`GEMINI_FALLBACK_MODELS`) and share a 25-second budget. If everything fails, a rule-based parser (shopping) or the best passage (policy) is returned. If the embedding API is down, policy search falls back to keyword search. Embeddings deliberately have no fallback model, because vectors from different models cannot be compared.

## Retrieval evaluation

`npm run eval` runs 31 answerable and 10 out-of-scope questions (`server/eval/questions.json`) against 11 policy sections and writes `server/eval/results.json`. "Top 1" means the correct section was ranked first.

| Retriever | Top 1 | Top 3 | MRR | Top 1, paraphrased questions | Top 1, exact-wording questions |
|---|---|---|---|---|---|
| Original keyword matcher | 21/31 (68%) | 28/31 (90%) | 0.80 | 9/17 | 9/10 |
| Postgres full-text search | 19/31 (61%) | 28/31 (90%) | 0.77 | 8/17 | 9/10 |
| Vector (pgvector) | 28/31 (90%) | 31/31 (100%) | 0.95 | 16/17 | 8/10 |
| **Hybrid** (full-text + vector) | 25/31 (81%) | 31/31 (100%) | 0.90 | 13/17 | 9/10 |

*Embeddings: `gemini-embedding-001:768`, hybrid distance guard 0.7, cutoff k=5. Generated 2026-12-02.*

**Reading the results**
- Vector search fixes the original weakness: questions that share few words with the policy text. Paraphrased questions went from 9/17 to 16/17 first-place hits.
- On this question set, vector search alone scored slightly higher than hybrid (top 1: 28 against 25 of 31). The full-text side ranked paraphrased questions poorly on its own (8 of 17 first-place hits), which probably drags the merged ranking down; it does not weight title words, and improving that is untested. Hybrid still keeps a perfect top 3 and is the default because exact terms are a known weak spot of pure vector search, but this question set barely tests that, so the rationale is not demonstrated here.
- The set is small and hand-written, so a gap of a few questions is not conclusive. Add your own questions before drawing conclusions, and keep some questions out of any tuning.

**Known limitation: out-of-scope refusal.** At the current `RAG_MAX_DISTANCE` of 0.7, the distance guard refused 0 of 10 out-of-scope questions. Lowering it to 0.45 refused 5 of 10 while all 31 answerable questions were still answered. That sweep used the same questions, so treat it as indicative. Until the threshold is recalibrated on fresh questions, refusals rely mostly on Gemini following its "answer only from the passages" instruction.

## Getting started

**Prerequisites:** Node.js 20.10 or newer (22 recommended), a free [Supabase](https://supabase.com) project, a [Gemini API key](https://aistudio.google.com).

1. **Install:** `npm run install:all`
2. **Create the schema:** in Supabase open *SQL Editor*, paste `server/db/schema.sql` and run it. It enables pgvector, creates 8 tables and turns on Row Level Security.
3. **Configure:** copy `server/.env.example` to `server/.env` and fill it in. Use the *Session pooler* connection string from Supabase (*Connect*) as `DATABASE_URL`. If the database password contains special characters, use the separate `DB_*` variables described in the file or choose a simpler password.
4. **Check the connection:** `npm run db:check` (expect `tables: 8` and `vectorOps: true`).
5. **Load demo data:** `npm run seed`
6. **Create embeddings:** `npm run embed` (fills the vector column for the policy sections and prints sample searches).
7. **Run:** `npm run dev`, then open http://localhost:5173

**Demo login:** `demo@shopsmart.com` / `demo1234` (Prime member)

Single-port mode, as in production: `npm run build && npm start`, then open http://localhost:5000.

## Demo script

| Step | Do this | What it shows |
|---|---|---|
| 1 | AI panel: *"Suggest a laptop under $1000 for Java development and AI projects"* | Intent extraction, SQL filtering and ranking, a reason per pick |
| 2 | Follow up: *"Only Lenovo please"*, then *"cheapest first"* | Multi-turn refinement |
| 3 | *"Cheapest wireless noise cancelling headphones"* | Sorting and tag matching |
| 4 | Tick **Compare** on 2 or 3 laptops, open the Compare tab | Side-by-side specs |
| 5 | Log in, add to cart and wishlist, place an order | Transactional checkout, reduced stock, delivery estimate by tier |
| 6 | **Policy Q&A** tab: *"How long until I get my money back after a return?"* | Hybrid retrieval finds the refund policy without the word "refund" |
| 7 | **Policy Q&A**: *"Can I pay with cryptocurrency?"* | Should decline instead of guessing (see the calibration note above) |

## Project layout

```
client/                React + Vite UI
server/
  db/schema.sql        tables, indexes (GIN, HNSW), Row Level Security
  db/check.js          connection and pgvector check
  src/index.js         Express app, health check, graceful shutdown
  src/routes/          auth, products, cart/wishlist/orders, ai
  src/lib/             shopAssistant, knowledge (hybrid RAG), embeddings, Gemini client, query builder
  src/seed/            demo data, seeder, embedding script
  test/                unit tests (no database needed)
  eval/                retrieval evaluation: questions, metrics, script, saved results
```

## API

| Method | Route | Notes |
|---|---|---|
| GET | `/api/health` | Server, database and Gemini status |
| GET | `/api/products` | `q, category, subCategory, brand, minPrice, maxPrice, minRating, inStock, sort, page, limit` |
| GET | `/api/products/meta`, `/compare?ids=`, `/:productId` | Category tree and brands, comparison, single product |
| POST | `/api/auth/register`, `/login` | JWT; GET `/api/auth/me`, PUT `/api/auth/preferences` |
| GET, POST | `/api/wishlist`, `/api/wishlist/:id` | Login required (POST toggles) |
| GET, PUT | `/api/cart` | Login required (PUT sets a quantity, 0 removes) |
| GET, POST | `/api/orders` | Login required; POST is a transactional checkout |
| POST | `/api/ai/shop` | `{message, history, lastFilters}`, guests allowed |
| POST | `/api/ai/ask` | `{question}`, returns answer, confidence, sources and `retrieval: "hybrid"` or `"keyword"` |

## Testing

`npm test` runs 27 unit tests (SQL builder, embeddings client, evaluation metrics, question-set checks). They need no database or API keys. `npm run eval` runs the retrieval evaluation and needs the embeddings from `npm run embed`.

## Deployment (Render)

One web service serves both the API and the built React app.

| Setting | Value |
|---|---|
| Build command | `npm install --include=dev --prefix client && npm run build --prefix client && npm install --prefix server` |
| Start command | `npm start --prefix server` |
| Health check path | `/api/health` |
| Region | Singapore (close to a Supabase Tokyo project) |
| Environment | `NODE_VERSION=22`, `DATABASE_URL` (Supabase Session pooler), `GEMINI_API_KEY`, `GEMINI_MODEL`, `JWT_SECRET` (a long random string) |

Free instances sleep when idle, so the first request can take 30 to 60 seconds. After deploying, open `/api/health` and expect `"db": true`. Never commit real keys or passwords: secrets belong in Render's environment settings and in the git-ignored `server/.env`.

## Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| `Invalid URL` on start | Special characters in the password inside `DATABASE_URL`. URL-encode them, use the `DB_*` variables, or pick a simpler password. |
| `only N of 8 tables found` | `server/db/schema.sql` has not been run in the Supabase SQL Editor. |
| `db:check` warns that pgvector operators are not on the search_path | Run `alter role postgres set search_path to public, extensions;` in the SQL Editor. |
| Assistant answers show "offline mode" | Gemini is failing: check the server log for the status code (404 means the model was retired, set `GEMINI_MODEL`; 503 is a temporary overload and is retried automatically). |
| Policy answers show `retrieval: "keyword"` | No embeddings stored yet (`npm run embed`) or the embedding API is unavailable. |
| Connection errors after the app was idle | Free Supabase projects can pause when unused; restore the project in the dashboard. |

## From MongoDB to PostgreSQL

The first version used MongoDB Atlas and is kept on the `shopsmart-ai-mongodb` branch. The migration to Postgres was done in small commits, each of which can be read on its own: schema with pgvector, connection pool, seed script, parameterised SQL filters, catalog, auth, transactional orders, assistant queries, removal of MongoDB, resilient Gemini client, embeddings, hybrid retrieval and evaluation.

Why Postgres: ACID transactions for stock and orders, `jsonb` plus GIN indexes for flexible product specs, case-insensitive indexes that Mongo regex filters could not use, and pgvector so vectors and relational data live in one database.

## Design notes and limitations

- Payment and delivery events are simulated.
- Membership tier is chosen at sign-up to demonstrate different delivery estimates; a real shop would derive it from payment or an admin.
- Database TLS uses `rejectUnauthorized: false`; production should pin the Supabase CA certificate.
- No rate limiting on the AI endpoints yet, and the JWT is kept in `localStorage` (an httpOnly cookie is safer).
- Retrieval quality was measured on a small, hand-written question set; the distance threshold still needs recalibration (see above).