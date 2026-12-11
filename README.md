# ViralLens — Chat With Your Documents

Sign up, upload PDFs, ask questions in plain language, get answers with sources —
only from your own documents.

## Running it

Requirements: Docker Desktop (for Postgres), Node 20+ (`nvm use` picks it up from
`.nvmrc`), and a [Gemini API key](https://aistudio.google.com/apikey).

```bash
npm install
cp backend/.env.example backend/.env        # then paste your GEMINI_API_KEY in
cp frontend/.env.local.example frontend/.env.local

npm run dev
```

That one command: starts Postgres (pgvector image) in Docker, waits for it, runs
the Prisma migration, and starts the backend (`:4000`) and frontend (`:3000`)
together. Open `http://localhost:3000`, sign up, upload a PDF, go to Chat.

`npm run db:down` stops Postgres when you're done.

## How it works

**Stack**: Next.js + Tailwind (frontend), Express + TypeScript (backend),
Postgres + [pgvector](https://github.com/pgvector/pgvector) (one database for
both app data and embeddings), Prisma as the ORM (with raw SQL for the vector
column and similarity search, since Prisma has no native vector type), Google
Gemini for both chat generation (`gemini-2.5-flash`) and embeddings
(`gemini-embedding-001`, truncated to 768 dimensions).

**Auth**: email + password, bcrypt-hashed, JWT in an httpOnly cookie. Every
document/chunk/chat-message query is filtered by the authenticated `userId`
pulled server-side from that JWT — no endpoint accepts a user id from the
client, so there's no way for one user's request to reach another user's rows.

**Upload → ready pipeline**: a PDF is stored on disk (`data/uploads/<userId>/`)
and a `Document` row is created with `status=processing`; the HTTP response
returns immediately. In the background: `pdfjs-dist` extracts each page's text
items with their x/y positions, groups them into lines, and — when a line's
items have unusually wide left-to-right gaps (a strong signal of table columns
rather than prose) — joins the cells with `" | "` so a table row survives as
`Region | Product | Revenue | Change` instead of collapsing into word soup.
Pages are chunked (~1200 chars, 200 overlap, never split across a page
boundary so every chunk has one unambiguous citation), each chunk is embedded
and stored with its page number, and a one-sentence summary is generated so a
document someone else wrote is still scannable from the list. The frontend
polls while anything is `processing`.

**Chat**: the question is embedded, pgvector's cosine operator finds the
top-8 chunks scoped to `userId` and `status=ready`, the full (untruncated)
chunk text is handed to Gemini with an instruction to answer only from that
context and cite sources as `[1]`, `[2]`, etc. The response is parsed for which
sources it actually cited, and only those are returned to the UI as expandable
source cards (document, page, excerpt) — so every claim is traceable and an
unsupported question gets an honest "the documents don't contain that" instead
of a guess.

**Versioning**: uploading a PDF with "replace existing document" selected
hard-deletes the old document's chunks, embeddings, and file from disk as soon
as the new version is safely stored, and the new version takes over the slot
(`version` increments). This was the simplest mechanism that satisfied both
"I can't have answers coming from the old version" and "when I delete
something, I expect it gone" with one code path, instead of two.

**Deletion**: always a hard delete — DB rows gone, file removed from disk,
immediately. No trash/soft-delete state.

## Decisions and trade-offs

- **Single chat thread per user, across all their documents** (not
  per-document, not multiple named conversations). Matches how people
  actually ask questions ("which contract has the longer notice period?")
  and keeps the UI to one page. Cost: no way to scope a question to just one
  document if you have many unrelated ones — you rely on retrieval picking
  the right chunks, which worked well in testing but is a real limitation at
  large document counts.
- **One LLM provider (Gemini) for both chat and embeddings.** Fewer API keys
  to manage, one less thing to configure for someone running this. Trade-off:
  tied to one vendor's embedding quality/availability.
- **Postgres+pgvector instead of a dedicated vector DB.** One Docker service,
  one `npm run dev`, no separate infra to stand up for a take-home. At real
  scale (millions of chunks) a purpose-built vector store or an IVFFlat/HNSW
  tuning pass would matter more than it does here.
- **Local disk for file storage**, not S3/GCS. Correct trade-off for a local
  take-home; the obvious swap for a real deployment (noted as a risk below).
- **Hard delete everywhere**, no retention window. Matches "when I delete
  something, I expect it to be gone" literally. Trade-off: no undo if someone
  deletes by mistake.
- **No streaming tokens.** The response comes back as one chunk. Simpler and
  more reliable to get right in the time available; a production version
  would stream for perceived latency.

## What I chose not to build, and why

- **OCR for scanned/image PDFs.** Only PDFs with a real text layer are
  supported. Added OCR (e.g. Tesseract) would help with "my files are long
  PDFs full of tables," but scanned-image support is a meaningfully different
  pipeline (image preprocessing, OCR confidence, often worse table fidelity)
  and I'd rather ship solid text-layer handling than half-finish two paths.
- **A real job queue** (Redis/BullMQ, retries, dead-letter handling) for
  ingestion. At this scale a single async function with a `status` column and
  no retry is enough, and is honest about failing visibly (`status=failed` +
  `errorMessage`) rather than silently retrying forever.
- **Password reset / email verification.** Out of scope for proving out RAG
  correctness and privacy; any real auth provider would replace the homemade
  bcrypt+JWT scheme anyway.
- **Multiple named conversations / per-document chat scoping.** See trade-off
  above — cut for time, not because it's hard.

## Biggest risks

1. **Scanned/image-only PDFs silently produce no usable content.** The
   pipeline correctly detects "no extractable text" and marks the document
   `failed` with a clear message rather than pretending to have ingested it —
   but a user who doesn't read the status badge could still think their
   scanned contract is searchable when it isn't.
2. **Local disk storage doesn't survive container/volume loss and doesn't
   horizontally scale.** Swapping to S3-compatible storage behind the same
   `filePath` abstraction is the first thing I'd do before any real
   deployment.
3. **Retrieval quality on documents with ambiguous or repeated numbers across
   pages/versions.** Table-heavy financial documents are exactly the case
   where a chunk boundary landing in the wrong place could attribute a number
   to the wrong row — I mitigated this (chunks never span pages, full chunk
   text is sent to the model, not a truncated preview — see `CLAUDE.md` for
   how I caught the truncation bug), but with much larger or denser tables
   than my test fixtures this could still misfire.
4. **Single ingestion attempt, no retry.** A transient Gemini API error during
   embedding fails the whole document rather than retrying — acceptable at
   take-home scale, not acceptable in production without backoff/retry.
5. **No rate limiting on auth or chat endpoints.** Fine for a single grader
   testing it; not fine as a public-facing app.

## Known dependency issue

`npm audit` reports one moderate-severity advisory in `uuid` (via `gaxios`, a
transitive dependency of Google's auth library pulled in by `@google/genai`).
It's not a direct dependency and not reachable through how this app uses the
SDK; fixing it requires an upstream release, not an app-level change.
