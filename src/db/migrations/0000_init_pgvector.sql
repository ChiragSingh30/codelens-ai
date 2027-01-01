-- CodeLens AI — Initial PostgreSQL + pgvector Schema
-- Safe to run directly in Supabase SQL Editor or via Drizzle migrations.

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$ BEGIN
  CREATE TYPE repo_status AS ENUM ('pending', 'indexing', 'ready', 'failed');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE chat_role AS ENUM ('user', 'assistant', 'system');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS repos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  url text NOT NULL UNIQUE,
  owner text NOT NULL,
  name text NOT NULL,
  default_branch text NOT NULL DEFAULT 'main',
  description text,
  language text,
  stars integer NOT NULL DEFAULT 0,
  commit_sha text,
  status repo_status NOT NULL DEFAULT 'pending',
  error_message text,
  summary text,
  tech_stack jsonb NOT NULL DEFAULT '[]'::jsonb,
  entry_points jsonb NOT NULL DEFAULT '[]'::jsonb,
  indexed_files jsonb NOT NULL DEFAULT '[]'::jsonb,
  indexed_file_count integer NOT NULL DEFAULT 0,
  chunk_count integer NOT NULL DEFAULT 0,
  indexed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS repos_owner_name_idx
  ON repos (owner, name);

CREATE TABLE IF NOT EXISTS code_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  repo_id uuid NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  file_path text NOT NULL,
  chunk_index integer NOT NULL,
  content text NOT NULL,
  start_char integer NOT NULL DEFAULT 0,
  end_char integer NOT NULL DEFAULT 0,
  language text,
  token_estimate integer NOT NULL DEFAULT 0,
  embedding vector(768) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS code_chunks_repo_id_idx
  ON code_chunks (repo_id);

CREATE INDEX IF NOT EXISTS code_chunks_repo_file_idx
  ON code_chunks (repo_id, file_path);

CREATE INDEX IF NOT EXISTS code_chunks_embedding_hnsw_idx
  ON code_chunks USING hnsw (embedding vector_cosine_ops);

CREATE TABLE IF NOT EXISTS chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  repo_id uuid NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  role chat_role NOT NULL,
  content text NOT NULL,
  citations jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS chat_messages_repo_created_idx
  ON chat_messages (repo_id, created_at);
