import { cosineDistance, eq, sql } from "drizzle-orm";
import { codeChunks, getDb, type CodeCitation, type Repo } from "@/db";
import { embedQuery } from "@/lib/ai";

export interface RetrievedCodeChunk {
  id: string;
  filePath: string;
  chunkIndex: number;
  content: string;
  startChar: number;
  endChar: number;
  language: string | null;
  similarity: number;
}

export const DEFAULT_TOP_K = 8;

/**
 * Retrieves the most semantically similar code chunks for a repo using
 * pgvector cosine distance (`<=>`), backed by the HNSW index on `embedding`.
 */
export async function retrieveRelevantChunks(params: {
  repoId: string;
  query: string;
  topK?: number;
}): Promise<RetrievedCodeChunk[]> {
  const { repoId, query, topK = DEFAULT_TOP_K } = params;
  const queryEmbedding = await embedQuery(query);
  const db = getDb();

  const distanceExpr = cosineDistance(codeChunks.embedding, queryEmbedding);
  const similarityExpr = sql<number>`1 - (${distanceExpr})`;

  const rows = await db
    .select({
      id: codeChunks.id,
      filePath: codeChunks.filePath,
      chunkIndex: codeChunks.chunkIndex,
      content: codeChunks.content,
      startChar: codeChunks.startChar,
      endChar: codeChunks.endChar,
      language: codeChunks.language,
      similarity: similarityExpr,
    })
    .from(codeChunks)
    .where(eq(codeChunks.repoId, repoId))
    .orderBy(distanceExpr)
    .limit(topK);

  return rows.map((row) => ({
    ...row,
    similarity: Number(Number(row.similarity).toFixed(4)),
  }));
}

export function extractCitations(chunks: RetrievedCodeChunk[]): CodeCitation[] {
  const seen = new Set<string>();
  const citations: CodeCitation[] = [];

  for (const chunk of chunks) {
    const key = `${chunk.filePath}:${chunk.chunkIndex}`;
    if (seen.has(key)) continue;
    seen.add(key);
    citations.push({
      filePath: chunk.filePath,
      chunkIndex: chunk.chunkIndex,
      startChar: chunk.startChar,
      endChar: chunk.endChar,
      similarity: chunk.similarity,
    });
  }

  return citations;
}

export function buildRagSystemPrompt(params: {
  repo: Pick<
    Repo,
    "owner" | "name" | "description" | "techStack" | "entryPoints" | "indexedFileCount"
  >;
  chunks: RetrievedCodeChunk[];
}): string {
  const { repo, chunks } = params;

  const contextBlock =
    chunks.length > 0
      ? chunks
          .map(
            (chunk, idx) =>
              `### [${idx + 1}] ${chunk.filePath} (chunk #${chunk.chunkIndex}, similarity: ${chunk.similarity})\n\`\`\`${chunk.language || "text"}\n${chunk.content}\n\`\`\``
          )
          .join("\n\n")
      : "(No matching code chunks were retrieved from the vector index.)";

  return [
    `You are CodeLens AI, an expert senior software engineer helping a developer understand the GitHub repository "${repo.owner}/${repo.name}".`,
    repo.description ? `Repository description: ${repo.description}` : "",
    repo.techStack?.length
      ? `Detected tech stack: ${repo.techStack.join(", ")}`
      : "",
    repo.entryPoints?.length
      ? `Key entry points: ${repo.entryPoints.join(", ")}`
      : "",
    `Indexed files available: ${repo.indexedFileCount}`,
    "",
    "INSTRUCTIONS:",
    "1. Base your answers strictly on the retrieved code excerpts below and the repository metadata above.",
    "2. Always cite exact file paths using inline code backticks (e.g., `src/lib/auth.ts`) whenever referencing logic, types, routes, or config.",
    "3. Include concise fenced Markdown code blocks with the right language tag when illustrating snippets.",
    "4. If the retrieved snippets do not contain enough evidence to answer a question completely, say so clearly and mention which relevant files might be outside the indexed subset.",
    "5. Be direct, structured, and easy to scan—use short headings or bullet lists when explaining multi-step flows.",
    "",
    "RETRIEVED CODE CONTEXT:",
    contextBlock,
  ]
    .filter(Boolean)
    .join("\n");
}
