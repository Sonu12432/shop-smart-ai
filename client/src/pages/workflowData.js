// Content of the /workflow page. Every statement here was checked against the server code named in `file`.
// If you change server/src/lib/knowledge.js or shopAssistant.js, update the matching step.
//
// nodes: `at` = [column, row, column span, row span] on the horizontal (desktop) layout.
//        On narrow screens the nodes simply stack in the order they are listed.
// edges: `d` / `m` = how the connector is routed on desktop / mobile (see routes in FlowDiagram.jsx).
//        m: null hides a connector on mobile.

const KNOWLEDGE = 'server/src/lib/knowledge.js';
const SHOP = 'server/src/lib/shopAssistant.js';

const policy = {
  value: 'policy',
  text: 'Policy Q&A (RAG)',
  intro: 'Retrieval-augmented generation: the server first finds the policy sections that fit the question, then Gemini may only use those sections to answer.',
  example: 'How long until I get my money back after a return?',
  columns: 6,
  lanes: [
    { row: 1, text: 'Offline indexing', note: 'run ahead of time with npm run seed and npm run embed', before: 'docs' },
    { row: 3, text: 'At question time', note: 'every time someone asks', before: 'ask' },
  ],
  nodes: [
    { id: 'docs', kind: 'offline', at: [1, 2], title: 'Policy sections', short: '11 sections of returns, refunds, shipping and more',
      in: 'The store’s policy documents, one entry per section.', out: 'One row per section in knowledge_chunks, with document, section, version and text.', file: 'server/src/seed/run.js' },
    { id: 'index', kind: 'offline', at: [2, 2], title: 'Embed each section', short: 'gemini-embedding-001, 768 dimensions',
      in: 'Rows without a vector, or with one made by another model. The text sent is “document: section. content”.', out: 'A vector of 768 numbers per section, scaled to length 1.', file: 'server/src/seed/embed.js' },
    { id: 'store', kind: 'offline', at: [3, 2], title: 'knowledge_chunks', short: 'Vectors in pgvector next to a full-text index',
      in: 'The section text, its vector and the name of the model that made it.', out: 'One Postgres table that supports both searches. Postgres builds the full-text column itself.', file: 'server/db/schema.sql' },

    { id: 'ask', n: '1', at: [1, 4, 1, 2], title: 'User asks', short: 'POST /api/ai/ask',
      in: 'The question typed in the Policy Q&A tab.', out: 'The question, cut to 400 characters. An empty one is rejected.', file: 'server/src/routes/ai.js' },
    { id: 'embed', n: '2', at: [2, 4, 1, 2], title: 'Embed the question', short: 'Cached, up to 200 entries',
      in: 'The question text.', out: 'A 768-number vector from the same model as the index. A question asked before comes from the cache.', file: 'server/src/lib/embeddings.js' },
    { id: 'fts', n: '3a', half: true, at: [3, 4], title: 'Full-text search', short: 'Same words, up to 20',
      in: 'The question’s words, reduced to their stems. Matching any one word is enough.', out: 'Up to 20 sections, ranked by how well the words match.', file: KNOWLEDGE },
    { id: 'vec', n: '3b', half: true, at: [3, 5], title: 'Vector search', short: 'Same meaning, up to 20',
      in: 'The question’s vector.', out: 'Up to 20 sections, ranked by cosine distance. Only vectors from the current embedding model are compared.', file: KNOWLEDGE },
    { id: 'kwonly', kind: 'fallback', at: [3, 6], title: 'Keyword search only', short: 'If embedding or hybrid search fails',
      in: 'The question text, after an error in step 2 or 3.', out: 'The top 3 full-text matches, with nothing to merge. The response is labelled retrieval: "keyword".', file: KNOWLEDGE },
    { id: 'merge', n: '4', at: [4, 4, 1, 2], title: 'Merge and keep', short: 'Reciprocal Rank Fusion, k = 60',
      in: 'Both ranked lists, merged in the same SQL query that made them.', out: 'The top 3 sections. A section counts if keywords matched it or its vector distance is within RAG_MAX_DISTANCE (default 0.7).', file: KNOWLEDGE },
    { id: 'none', kind: 'fallback', at: [4, 6], title: '“Couldn’t find this”', short: 'If no section is left. Gemini is not called',
      in: 'An empty result list.', out: 'A fixed message, low confidence and a follow-up flag, returned straight to the user.', file: KNOWLEDGE },
    { id: 'gemini', n: '5', at: [5, 4, 1, 2], title: 'Gemini answers', short: 'Only from the top 3 sections',
      in: 'The question and up to 3 sections, with the instruction to answer only from them.', out: 'JSON: answer, confidence, the sections it used, and whether a follow-up is needed.', file: KNOWLEDGE },
    { id: 'passage', kind: 'fallback', at: [5, 6], title: 'Top passage as it is', short: 'If Gemini is unavailable or fails',
      in: 'The best-ranked section.', out: 'Its text, unchanged. Confidence is medium if both searches found it, otherwise low.', file: KNOWLEDGE },
    { id: 'reply', n: '6', at: [6, 4, 1, 2], title: 'Response', short: 'Answer, confidence, sources, follow-up flag',
      in: 'Gemini’s JSON, checked by the server.', out: 'The answer with its confidence, each source’s document, section and version, and a flag if a follow-up is needed.', file: 'client/src/components/Assistant.jsx' },
  ],
  edges: [
    { from: 'docs', to: 'index', kind: 'offline', d: ['right'], m: ['trunk'] },
    { from: 'index', to: 'store', kind: 'offline', d: ['right'], m: ['trunk'] },
    { from: 'store', to: 'fts', kind: 'offline', d: ['down'], m: null },
    { from: 'ask', to: 'embed', d: ['right'], m: ['trunk'] },
    { from: 'embed', to: 'fts', d: ['right'], m: ['trunk'] },
    { from: 'embed', to: 'vec', d: ['right'], m: ['split'] },
    { from: 'fts', to: 'merge', d: ['right'], m: ['trunk'] },
    { from: 'vec', to: 'merge', d: ['right'], m: ['join'] },
    { from: 'merge', to: 'gemini', d: ['right'], m: ['trunk'] },
    { from: 'gemini', to: 'reply', d: ['right'], m: ['trunk'] },
    { from: 'embed', to: 'kwonly', kind: 'fallback', d: ['downRight'], m: ['branch'] },
    { from: 'vec', to: 'kwonly', kind: 'fallback', d: ['down'], m: null },
    { from: 'kwonly', to: 'merge', kind: 'fallback', d: ['gapUp', 0.2], m: ['rejoin'] },
    { from: 'merge', to: 'none', kind: 'fallback', d: ['down', 0.6], m: ['branch'] },
    { from: 'gemini', to: 'passage', kind: 'fallback', d: ['down'], m: ['branch'] },
    { from: 'passage', to: 'reply', kind: 'fallback', d: ['rightUp', 0.5], m: ['rejoin'] },
  ],
  walk: [
    { ids: ['ask'], text: 'The question is well under 400 characters, so it is sent unchanged.' },
    { ids: ['embed'], text: 'The whole question becomes one vector. Asking it again would reuse the cached vector.' },
    { ids: ['fts', 'vec'], text: 'Full-text search looks for the stems long, get, money, back and return. Vector search compares meaning, so it can reach a section about refunds even though the question never says “refund”.' },
    { ids: ['merge'], text: 'The two rankings are merged. A section that ranks well in both lists rises to the top, and the best 3 are kept.' },
    { ids: ['gemini'], text: 'Gemini gets those sections and the question, and must answer only from them.' },
    { ids: ['reply'], text: 'The user sees the answer with its confidence and sources. Ask this in the shop’s Policy Q&A tab to see the real reply.' },
  ],
};

const shop = {
  value: 'shop',
  text: 'Product search (LLM + SQL)',
  intro: 'This is not RAG: there are no embeddings and no vector search here. Gemini turns the message into filters, and ordinary SQL finds the products.',
  example: 'Suggest a laptop under $1000 for Java development and AI projects',
  columns: 4,
  lanes: [
    { row: 1, text: 'Understand the request', before: 'msg' },
    { row: 4, text: 'Find and explain', before: 'sql' },
  ],
  nodes: [
    { id: 'msg', n: '1', at: [1, 2], title: 'User message', short: 'POST /api/ai/shop',
      in: 'The message (cut to 500 characters), the recent chat and the previous filters.', out: 'One request to the assistant. If the user is logged in, their tier, usual budget and preferred brands go along as soft hints.', file: 'server/src/routes/ai.js' },
    { id: 'extract', n: '2', at: [2, 2], title: 'Gemini extracts filters', short: 'Message → JSON, using the real catalog’s words',
      in: 'The message, the last 4 chat entries, the previous filters, and the catalog’s real categories, brands and tags.', out: 'JSON filters: category, budget, brands, tags, RAM, storage, rating, sort order, or a clarifying question.', file: SHOP },
    { id: 'rules', kind: 'fallback', at: [2, 3], title: 'Rule-based parser', short: 'If Gemini cannot extract the filters',
      in: 'The same message and previous filters.', out: 'The same kind of filters, found with word patterns. Step 7 then uses template reasons too, without calling Gemini.', file: SHOP },
    { id: 'check', n: '3', at: [3, 2], title: 'Server checks values', short: 'Unknown categories, brands and tags are dropped',
      in: 'The JSON filters, from Gemini or from the rule-based parser.', out: 'Filters that contain only categories, brands and tags that exist in the catalog.', file: SHOP },
    { id: 'vague', n: '4', at: [4, 2], title: 'Clear enough?', short: 'Is there a category, tag or keyword to search with?',
      in: 'The checked filters and any clarifying question.', out: 'Usually: go on to the search. The question is asked only if there is no category, tag or keyword at all.', file: SHOP },
    { id: 'clarify', kind: 'fallback', at: [4, 3], title: 'Clarifying question', short: 'If the request is too vague',
      in: 'A request without a category, tag or keyword.', out: 'One short question back to the user. No search is run.', file: SHOP },
    { id: 'sql', n: '5', at: [1, 5], title: 'SQL search', short: 'Filters, scores and sorts, up to 24 matches',
      in: 'The checked filters, passed as SQL parameters and never pasted into the query text.', out: 'Up to 24 products plus the total count. Matching tags raise a product’s score; they do not exclude products.', file: SHOP },
    { id: 'relax', n: '6', kind: 'fallback', at: [1, 6], title: 'Relax one filter', short: 'If nothing matches: brand, RAM, storage, then rating',
      in: 'A search with no matches.', out: 'The same search with one soft requirement fewer, until something matches. Budget, category and product type are never relaxed, and the user is told what was.', file: SHOP },
    { id: 'explain', n: '7', at: [2, 5], title: 'Gemini picks and explains', short: 'Up to 4 of the top 6, one reason each',
      in: 'The top 6 products with price, rating, stock, tags and specs.', out: 'Up to 4 product IDs with a reason each, and a summary. IDs that were not among the 6 are dropped.', file: SHOP },
    { id: 'template', kind: 'fallback', at: [2, 6], title: 'Template reasons', short: 'If only the explanation fails',
      in: 'The top 4 products and their specs.', out: 'Reasons built from specs, matching tags, rating and price, without an LLM.', file: SHOP },
    { id: 'show', n: '8', at: [3, 5, 2], title: 'Grid and chat update', short: 'All returned matches in the grid, the first 3 picks in the chat',
      in: 'Matches, picks, reasons, summary and the filters that were used.', out: 'The product grid shows the matches and marks the picks. The filters are kept, so a follow-up such as “only Lenovo” can refine them.', file: 'client/src/App.jsx' },
  ],
  edges: [
    { from: 'msg', to: 'extract', d: ['right'], m: ['trunk'] },
    { from: 'extract', to: 'check', d: ['right'], m: ['trunk'] },
    { from: 'check', to: 'vague', d: ['right'], m: ['trunk'] },
    { from: 'vague', to: 'sql', d: ['wrap'], m: ['trunk'] },
    { from: 'sql', to: 'explain', d: ['right'], m: ['trunk'] },
    { from: 'explain', to: 'show', d: ['right'], m: ['trunk'] },
    { from: 'extract', to: 'rules', kind: 'fallback', d: ['down'], m: ['branch'] },
    { from: 'rules', to: 'check', kind: 'fallback', d: ['rightUp', 0.5], m: ['rejoin'] },
    { from: 'vague', to: 'clarify', kind: 'fallback', d: ['down'], m: ['branch'] },
    { from: 'sql', to: 'relax', kind: 'fallback', d: ['down', 0.35], m: ['branch'] },
    { from: 'relax', to: 'sql', kind: 'fallback', d: ['up', 0.65], m: ['up', 0.65] },
    { from: 'explain', to: 'template', kind: 'fallback', d: ['down'], m: ['branch'] },
    { from: 'template', to: 'show', kind: 'fallback', d: ['rightUp', 0.25], m: ['rejoin'] },
  ],
  walk: [
    { ids: ['msg'], text: 'A first message, so there are no previous filters to build on.' },
    { ids: ['extract'], text: 'Gemini is told to map “Java development” to the tag programming and “AI projects” to the tag ai. The expected filters are Laptops, a budget of 1000 and those two tags.' },
    { ids: ['check'], text: 'Laptops, programming and ai all exist in the demo catalog, so the server keeps them.' },
    { ids: ['vague'], text: 'There is a product type to search for, so no clarifying question is needed.' },
    { ids: ['sql'], text: 'Laptops up to $1000 are selected, and those tagged programming or ai score higher. The demo catalog has such laptops, so nothing needs relaxing and step 6 is skipped.' },
    { ids: ['explain'], text: 'Gemini compares the best 6 candidates, picks up to 4 and writes one sentence for each.' },
    { ids: ['show'], text: 'The grid shows the matches and the chat lists the first 3 picks. Send this message in the shop to see the real result.' },
  ],
};

export const FLOWS = [policy, shop];
export const REPO_FILE = 'https://github.com/Sonu12432/shop-smart-ai/blob/main/';
