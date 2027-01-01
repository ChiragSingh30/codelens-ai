export const CHUNK_SIZE = 1000;
export const CHUNK_OVERLAP = 150;

export interface CodeChunkDraft {
  filePath: string;
  chunkIndex: number;
  content: string;
  startChar: number;
  endChar: number;
  language: string;
  tokenEstimate: number;
}

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

/**
 * Splits a source file into overlapping chunks (~1000 chars, 150-char overlap),
 * preferring newline boundaries so code blocks stay readable.
 */
export function chunkCodeFile(params: {
  filePath: string;
  content: string;
  language: string;
  chunkSize?: number;
  chunkOverlap?: number;
}): CodeChunkDraft[] {
  const {
    filePath,
    content,
    language,
    chunkSize = CHUNK_SIZE,
    chunkOverlap = CHUNK_OVERLAP,
  } = params;

  const normalized = content.replace(/\r\n/g, "\n");
  if (!normalized.trim()) return [];

  if (normalized.length <= chunkSize) {
    return [
      {
        filePath,
        chunkIndex: 0,
        content: normalized,
        startChar: 0,
        endChar: normalized.length,
        language,
        tokenEstimate: estimateTokens(normalized),
      },
    ];
  }

  const chunks: CodeChunkDraft[] = [];
  let start = 0;
  let chunkIndex = 0;
  const maxChunksPerFile = 60; // Guard against unusually dense single files

  while (start < normalized.length && chunkIndex < maxChunksPerFile) {
    let end = Math.min(start + chunkSize, normalized.length);

    // Snap end back to a newline near the boundary for cleaner code slices
    if (end < normalized.length) {
      const searchStart = Math.max(start + Math.floor(chunkSize * 0.6), start);
      const newlinePos = normalized.lastIndexOf("\n", end);
      if (newlinePos > searchStart) {
        end = newlinePos + 1;
      }
    }

    const slice = normalized.slice(start, end);
    if (slice.trim().length > 0) {
      chunks.push({
        filePath,
        chunkIndex,
        content: slice,
        startChar: start,
        endChar: end,
        language,
        tokenEstimate: estimateTokens(slice),
      });
      chunkIndex++;
    }

    if (end >= normalized.length) break;

    let nextStart = Math.max(end - chunkOverlap, start + 1);
    // Align overlap start with the next line break when close
    const nextNewline = normalized.indexOf("\n", nextStart);
    if (nextNewline !== -1 && nextNewline < end && nextNewline - nextStart <= 60) {
      nextStart = nextNewline + 1;
    }

    start = nextStart;
  }

  return chunks;
}

export function buildEmbeddingInput(chunk: Pick<CodeChunkDraft, "filePath" | "language" | "content">): string {
  return `File: ${chunk.filePath} (${chunk.language})\n\n${chunk.content}`;
}
