# AI setup for this repo

This repo was built with Claude Code (Sonnet 5) as the sole implementer, from
an empty directory, for the ViralLens "Chat With Your Documents" take-home.

## How the session worked

1. Read the take-home brief, then used `AskUserQuestion` to settle three
   things that materially change the architecture before writing code: which
   LLM API key was available (Gemini), one-command local start vs. a hosted
   deploy, and whether PDF table handling should be layout-aware.
2. Entered plan mode and wrote a concrete architecture plan (provider,
   database, auth approach, versioning/deletion mechanism, file layout)
   before touching the filesystem, and got it approved before implementing.
3. Built backend and frontend directly (no scaffolding templates beyond
   `create-next-app` for boilerplate config files, which is not the same as
   using a ready-made "chat with your docs" product).
4. Verified the result against the API directly with `curl` (signup, upload,
   table-heavy PDF, chat, versioning/replace, hard delete, cross-user
   isolation) before touching the UI, then drove a real headless browser
   through signup → upload → chat to confirm the UI, not just the API.

## Conventions Claude was asked to follow (no formal CLAUDE.md rules file was
pre-existing — these are the operating defaults applied throughout)

- TypeScript throughout, strict mode on in both `tsconfig.json`s.
- No comments explaining *what* code does; only the rare comment explaining a
  non-obvious *why* (e.g. why chunk text, not a truncated preview, is sent to
  the model — see below).
- Every document/chunk/message query filtered by the authenticated user's id
  server-side; no client-supplied user id is ever trusted.
- Prefer hard deletes over soft-delete/trash state, per the brief's explicit
  "when I delete something, I expect it to be gone."

## One place the AI was wrong, and how it was caught

While testing a multi-fact question against a table-heavy PDF
("what was the YoY change for Cold-Chain Packaging in the West region, and
who is the contact for that region?"), the model answered the easy half
correctly and claimed the revenue figure "is not mentioned" — even though the
retrieval had in fact found the right chunk.

The root cause was in `backend/src/services/rag.ts`: the citation object's
`snippet` field (intentionally truncated to 400 characters, so the UI doesn't
show a huge wall of text under "Show sources") was being reused as the actual
context sent to the LLM. The table row with the answer was past character 400
in that chunk, so the model was telling the truth about what it could see —
it just couldn't see the whole chunk the retrieval had correctly surfaced.

This is exactly the failure mode the brief warns about — "a wrong answer is
worse than no answer" — except here it fired as a false negative (a
confident "not in the documents") rather than a hallucination, which is
arguably worse because it's not even contradicted by a citation; it just
looks like a well-cited, honest answer.

Caught by: deliberately asking a question that required a specific number
buried mid-table, then checking the raw DB row via `psql` to confirm the data
*was* in the chunk that got retrieved before concluding it was a prompt bug
rather than a retrieval bug. Fixed by sending full, untruncated chunk content
to the model and keeping the 400-char truncation only for the UI-facing
snippet — then re-ran the same question and got the correct, cited answer.

A second, smaller issue surfaced in the same test: the model sometimes cited
multiple sources as `[1, 2]` in one bracket instead of `[1][2]`, which the
citation-extraction regex didn't handle, silently dropping a real citation
from the UI. Fixed by broadening the regex to parse comma-separated numbers
inside a single bracket, and tightened the system prompt to ask for separate
brackets going forward.

A third, lower-stakes miss: the first implementation guessed
`text-embedding-004` as the Gemini embedding model name (a plausible model id
from general familiarity with Google's embedding offerings) without checking
it against this specific API key's available models. It 404'd on first real
ingestion attempt. Caught immediately by reading the actual error, then
confirmed the right model (`gemini-embedding-001`, truncated to 768
dimensions) by calling the `ListModels` endpoint directly rather than
guessing again.
