# CodeLens AI

**Instant Codebase Reader & Automated PR Reviewer**

Paste any public GitHub repository URL to map its architecture on an interactive node-flow canvas, chat with the codebase via `pgvector` RAG with exact file citations, and stream structured automated Pull Request reviews.

![Next.js 15](https://img.shields.io/badge/Next.js-15-000000?logo=next.js)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?logo=tailwindcss&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-pgvector-3ECF8E?logo=supabase&logoColor=white)
![Gemini](https://img.shields.io/badge/Google-Gemini-4285F4?logo=google)

**Live Demo:** [codelens-ai-ecru.vercel.app](https://codelens-ai-ecru.vercel.app)

---

## Features

- **Landing Pipeline (`/`)** — Paste any public GitHub URL (or click a sample repo chip) to stream real-time indexing progress across a 5-step horizontal node pipeline:
  `1 // Fetch Git Tree` → `2 // Filter Source Files` → `3 // Generate Embeddings` → `4 // Map Visual Code Nodes` → `5 // Ready for Chat & Review`.
- **Smart GitHub Ingestion & Caching (`/api/ingest`)** — Fetches recursive git trees via Octokit, filters out `node_modules`, `.git`, `dist`, `build`, lockfiles, images, fonts, binaries, and files over 100KB, prioritizes the top 45 core source files, chunks with ~1000-character overlapping windows (150-char overlap), embeds with Gemini, generates an architecture overview, and caches everything in Supabase PostgreSQL (`pgvector`).
- **Interactive Architecture Flow (`@xyflow/react`)** — Layered visual graph (`Entry / UI` → `API Routes` → `Core / Lib` → `DB / Schema` → `Config / Docs`) backed by real detected import edges from `GET /api/repos/:id/graph`, synced with the searchable File Explorer.
- **RAG Codebase Chat (`/api/chat`)** — Cosine similarity search against the HNSW `vector(768)` index with streamed Markdown responses, syntax-highlighted copyable code blocks, persistent chat history, and clickable file citation badges that pulse and highlight files in both the File Explorer and Node Flow canvas.
- **Automated PR Reviewer (`/api/pr-review`)** — Lists open Pull Requests for any public repo, visualizes changed files and risk/fix branches in a **Visual Diff Flow**, filters/truncates diffs safely, and streams structured reviews across 4 color-coded cards:
  - **Summary**
  - **Potential Bugs**
  - **Security & Performance**
  - **Actionable Suggestions**

---

## Tech Stack

- **Framework:** Next.js 15 (App Router, Turbopack) + TypeScript
- **UI & Visualization:** Tailwind CSS v4, Shadcn UI, Lucide Icons, `@xyflow/react` (React Flow), Framer Motion
- **Markdown & Highlighting:** `react-markdown`, `remark-gfm`, `rehype-highlight`, `highlight.js`
- **Database & Vector Store:** Supabase PostgreSQL + `pgvector` (HNSW cosine index) with Drizzle ORM (`postgres-js`, `prepare: false` for PgBouncer compatibility)
- **AI & Streaming:** Google Gemini (`gemini-3.5-flash-lite` for chat/PR reviews, `gemini-embedding-001` at 768 dims for embeddings) + Vercel AI SDK
- **GitHub API:** Octokit (`@octokit/rest`)

---

## Getting Started

### 1. Clone & install dependencies

```bash
git clone https://github.com/ChiragSingh30/codelens-ai.git
cd codelens-ai
npm install
```

### 2. Set up Supabase PostgreSQL + `pgvector`

Create a free project on [Supabase](https://supabase.com/), open the **SQL Editor**, and run:

```
src/db/migrations/0000_init_pgvector.sql
```

This enables the `vector` and `pgcrypto` extensions and creates the `repos`, `code_chunks` (with `vector(768)` and HNSW cosine index), and `chat_messages` tables.

### 3. Configure environment variables

Copy `.env.example` to `.env.local` and fill in your credentials:

```bash
cp .env.example .env.local
```

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | Yes | Supabase Transaction Pooler URI (port `6543`). Percent-encode special characters in your password and wrap in quotes if it contains `#`. |
| `GOOGLE_GENERATIVE_AI_API_KEY` | Yes | API key from [Google AI Studio](https://aistudio.google.com/app/apikey). |
| `GITHUB_TOKEN` | No | Optional read-only GitHub PAT. Raises API rate limit from 60 to 5,000 req/hr. |
| `DIRECT_URL` | No | Direct/Session Postgres URI (port `5432`) for running Drizzle Kit migrations. |
| `GEMINI_CHAT_MODEL` | No | Overrides default chat/review model (`gemini-3.5-flash-lite`). |
| `GEMINI_EMBEDDING_MODEL` | No | Overrides default embedding model (`gemini-embedding-001`). |
| `NEXT_PUBLIC_APP_URL` | No | Public app URL (e.g., your deployed Vercel domain). |

### 4. Run locally

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

---

## Deploying to Vercel

1. Push this repository to GitHub.
2. Import the repository into [Vercel](https://vercel.com/new).
3. Add the environment variables from `.env.example` in **Project Settings → Environment Variables** (at minimum `DATABASE_URL` and `GOOGLE_GENERATIVE_AI_API_KEY`, plus optional `GITHUB_TOKEN`).
4. Deploy. All API routes run dynamically on the Node.js runtime with zero filesystem writes or hardcoded `localhost` URLs.

---

## API Routes

| Route | Method | Description |
| --- | --- | --- |
| `/api/ingest` | `POST` | Ingests a public GitHub repo (or returns cache if already indexed). Supports NDJSON progress streaming (`stream: true`). |
| `/api/ingest` | `GET` | Fetches cached repo metadata by `?repoId=`, `?url=`, or lists recent repos. |
| `/api/chat` | `POST` | Runs `pgvector` cosine similarity search and streams a grounded answer with citations in `X-CodeLens-Citations`. |
| `/api/chat` | `GET` / `DELETE` | Loads or clears persisted chat history for `?repoId=`. |
| `/api/pr-review` | `GET` | Lists open Pull Requests for `?url=`. |
| `/api/pr-review` | `POST` | Fetches a filtered/truncated PR diff and streams a 4-section structured review with metadata in `X-CodeLens-PR`. |
| `/api/repos/[id]/graph` | `GET` | Returns indexed files, entry points, and detected import edges for the Architecture Flow canvas. |

---

## Project Structure

```text
src/
├── app/
│   ├── api/
│   │   ├── chat/route.ts               # Streaming RAG chat & history
│   │   ├── ingest/route.ts             # GitHub ingestion & caching
│   │   ├── pr-review/route.ts          # Open PR list & streaming review
│   │   └── repos/[id]/graph/route.ts   # Import-edge graph endpoint
│   ├── workspace/[id]/page.tsx         # Dynamic 3-panel workspace
│   ├── globals.css                     # Dark theme, React Flow & hljs styles
│   ├── layout.tsx                      # Root layout & MotionConfig
│   └── page.tsx                        # Landing page
├── components/                         # Reader, PR Reviewer, React Flow & UI
├── db/
│   ├── index.ts                        # Lazy Drizzle client (postgres-js)
│   ├── schema.ts                       # repos, code_chunks, chat_messages
│   └── migrations/0000_init_pgvector.sql
└── lib/                                # GitHub, chunking, AI, RAG, graph builders
```

---

## Scripts

```bash
npm run dev          # Start local dev server (Turbopack)
npm run build        # Create production build
npm run start        # Run production server
npm run lint         # Run ESLint
npm run typecheck    # Run TypeScript check (tsc --noEmit)
npm run db:push      # Push Drizzle schema to PostgreSQL
npm run db:studio    # Open Drizzle Studio
```

## License

MIT
