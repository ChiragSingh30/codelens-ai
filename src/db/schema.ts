import {
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";

/**
 * Google Gemini `text-embedding-004` outputs 768-dimensional vectors.
 * Keep this constant aligned with the embedding model in ingestion & RAG chat.
 */
export const EMBEDDING_DIMENSIONS = 768;

export const repoStatusEnum = pgEnum("repo_status", [
  "pending",
  "indexing",
  "ready",
  "failed",
]);

export const chatRoleEnum = pgEnum("chat_role", ["user", "assistant", "system"]);

export interface IndexedFileEntry {
  path: string;
  size: number;
  language: string;
  sha?: string;
}

export interface CodeCitation {
  filePath: string;
  chunkIndex: number;
  startChar: number;
  endChar: number;
  similarity?: number;
}

export const repos = pgTable(
  "repos",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    url: text("url").notNull().unique(),
    owner: text("owner").notNull(),
    name: text("name").notNull(),
    defaultBranch: text("default_branch").notNull().default("main"),
    description: text("description"),
    language: text("language"),
    stars: integer("stars").notNull().default(0),
    commitSha: text("commit_sha"),
    status: repoStatusEnum("status").notNull().default("pending"),
    errorMessage: text("error_message"),
    summary: text("summary"),
    techStack: jsonb("tech_stack").$type<string[]>().notNull().default([]),
    entryPoints: jsonb("entry_points").$type<string[]>().notNull().default([]),
    indexedFiles: jsonb("indexed_files")
      .$type<IndexedFileEntry[]>()
      .notNull()
      .default([]),
    indexedFileCount: integer("indexed_file_count").notNull().default(0),
    chunkCount: integer("chunk_count").notNull().default(0),
    indexedAt: timestamp("indexed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [uniqueIndex("repos_owner_name_idx").on(table.owner, table.name)]
);

export const codeChunks = pgTable(
  "code_chunks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    filePath: text("file_path").notNull(),
    chunkIndex: integer("chunk_index").notNull(),
    content: text("content").notNull(),
    startChar: integer("start_char").notNull().default(0),
    endChar: integer("end_char").notNull().default(0),
    language: text("language"),
    tokenEstimate: integer("token_estimate").notNull().default(0),
    embedding: vector("embedding", {
      dimensions: EMBEDDING_DIMENSIONS,
    }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("code_chunks_repo_id_idx").on(table.repoId),
    index("code_chunks_repo_file_idx").on(table.repoId, table.filePath),
    index("code_chunks_embedding_hnsw_idx").using(
      "hnsw",
      table.embedding.op("vector_cosine_ops")
    ),
  ]
);

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    role: chatRoleEnum("role").notNull(),
    content: text("content").notNull(),
    citations: jsonb("citations").$type<CodeCitation[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("chat_messages_repo_created_idx").on(table.repoId, table.createdAt),
  ]
);

export type Repo = typeof repos.$inferSelect;
export type NewRepo = typeof repos.$inferInsert;

export type CodeChunk = typeof codeChunks.$inferSelect;
export type NewCodeChunk = typeof codeChunks.$inferInsert;

export type ChatMessage = typeof chatMessages.$inferSelect;
export type NewChatMessage = typeof chatMessages.$inferInsert;
