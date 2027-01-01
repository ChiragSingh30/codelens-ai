import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { codeChunks, EMBEDDING_DIMENSIONS, getDb, repos } from "@/db";
import { embedDocuments, generateArchitectureOverview } from "@/lib/ai";
import {
  buildEmbeddingInput,
  chunkCodeFile,
  type CodeChunkDraft,
} from "@/lib/chunking";
import {
  createOctokit,
  fetchFilesContents,
  fetchRepoMetadata,
  fetchRepoTree,
  filterAndPrioritizeFiles,
  GitHubApiError,
  MAX_INDEXED_FILES,
  parseGitHubUrl,
} from "@/lib/github";
import {
  serializeRepo,
  type IngestProgressEvent,
  type PublicRepo,
} from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

const CHUNK_INSERT_BATCH_SIZE = 100;

const ingestBodySchema = z.object({
  url: z.string().min(1, "GitHub repository URL is required."),
  force: z.boolean().optional().default(false),
  stream: z.boolean().optional().default(false),
});

interface IngestResult {
  cached: boolean;
  repo: PublicRepo;
}

class IngestPipelineError extends Error {
  status: number;

  constructor(message: string, status = 500) {
    super(message);
    this.name = "IngestPipelineError";
    this.status = status;
  }
}

async function runIngestion(params: {
  url: string;
  force: boolean;
  emit: (event: IngestProgressEvent) => void;
}): Promise<IngestResult> {
  const { emit, force } = params;
  const parsed = parseGitHubUrl(params.url);
  const db = getDb();

  emit({
    stage: "checking_cache",
    message: `Checking cache for ${parsed.owner}/${parsed.name}...`,
    progress: 5,
  });

  // 1. Cache check — return immediately if already indexed and ready
  const existingRows = await db
    .select()
    .from(repos)
    .where(and(eq(repos.owner, parsed.owner), eq(repos.name, parsed.name)))
    .limit(1);
  const existing = existingRows[0];

  if (existing && existing.status === "ready" && !force) {
    const serialized = serializeRepo(existing);
    emit({
      stage: "ready",
      message: `Loaded ${existing.owner}/${existing.name} from cache.`,
      progress: 100,
      cached: true,
      repo: serialized,
    });
    return { cached: true, repo: serialized };
  }

  // 2. Fetch GitHub repo metadata & validate public access
  const octokit = createOctokit();
  emit({
    stage: "fetching_tree",
    message: `Fetching metadata & file tree for ${parsed.owner}/${parsed.name}...`,
    progress: 15,
  });

  const metadata = await fetchRepoMetadata(octokit, parsed.owner, parsed.name);

  // Upsert repo record as `indexing`
  const [repoRecord] = await db
    .insert(repos)
    .values({
      url: metadata.url,
      owner: metadata.owner,
      name: metadata.name,
      defaultBranch: metadata.defaultBranch,
      description: metadata.description,
      language: metadata.language,
      stars: metadata.stars,
      commitSha: metadata.commitSha,
      status: "indexing",
      errorMessage: null,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [repos.owner, repos.name],
      set: {
        url: metadata.url,
        defaultBranch: metadata.defaultBranch,
        description: metadata.description,
        language: metadata.language,
        stars: metadata.stars,
        commitSha: metadata.commitSha,
        status: "indexing",
        errorMessage: null,
        updatedAt: new Date(),
      },
    })
    .returning();

  try {
    // 3. Fetch full recursive git tree
    const { tree } = await fetchRepoTree(
      octokit,
      metadata.owner,
      metadata.name,
      metadata.defaultBranch
    );

    // 4. Smart file filtering & prioritization (top 45 core files <= 100KB)
    emit({
      stage: "filtering_files",
      message: `Filtering ${tree.length} repository items for core source files...`,
      progress: 30,
    });

    const selected = filterAndPrioritizeFiles(tree, MAX_INDEXED_FILES);
    if (selected.length === 0) {
      throw new IngestPipelineError(
        "No indexable source files found in this repository (files must be under 100KB and supported text/code types).",
        422
      );
    }

    // 5. Fetch blob contents concurrently
    emit({
      stage: "fetching_contents",
      message: `Reading ${selected.length} core source files from GitHub...`,
      progress: 45,
    });

    const sourceFiles = await fetchFilesContents(
      octokit,
      metadata.owner,
      metadata.name,
      selected
    );

    if (sourceFiles.length === 0) {
      throw new IngestPipelineError(
        "Could not read any non-binary text files from this repository.",
        422
      );
    }

    // 6. Chunk files (~1000 chars, 150-char overlap)
    emit({
      stage: "chunking",
      message: `Chunking ${sourceFiles.length} files into overlapping code segments...`,
      progress: 58,
    });

    const chunks: CodeChunkDraft[] = [];
    for (const file of sourceFiles) {
      const fileChunks = chunkCodeFile({
        filePath: file.path,
        content: file.content,
        language: file.language,
      });
      chunks.push(...fileChunks);
    }

    if (chunks.length === 0) {
      throw new IngestPipelineError(
        "Repository files produced zero indexable chunks.",
        422
      );
    }

    // 7. Generate embeddings with Gemini
    emit({
      stage: "generating_embeddings",
      message: `Generating embeddings for ${chunks.length} code chunks...`,
      progress: 72,
    });

    const embeddingInputs = chunks.map(buildEmbeddingInput);
    const embeddings = await embedDocuments(embeddingInputs);

    if (embeddings.length !== chunks.length) {
      throw new IngestPipelineError(
        `Embedding count mismatch: expected ${chunks.length}, received ${embeddings.length}.`,
        502
      );
    }

    const wrongDim = embeddings.find((v) => v.length !== EMBEDDING_DIMENSIONS);
    if (wrongDim) {
      throw new IngestPipelineError(
        `Embedding dimension mismatch: expected ${EMBEDDING_DIMENSIONS}, got ${wrongDim.length}.`,
        502
      );
    }

    // 8. Generate architecture overview with gemini-2.5-flash
    emit({
      stage: "generating_overview",
      message: "Generating architecture overview and detecting tech stack...",
      progress: 86,
    });

    const overview = await generateArchitectureOverview({
      owner: metadata.owner,
      name: metadata.name,
      description: metadata.description,
      language: metadata.language,
      files: sourceFiles,
    });

    // 9. Atomically replace chunks & finalize repo record in Supabase Postgres
    emit({
      stage: "saving",
      message: `Saving ${chunks.length} vectors to pgvector...`,
      progress: 94,
    });

    const indexedFileEntries = sourceFiles.map((f) => ({
      path: f.path,
      size: f.size,
      language: f.language,
      sha: f.sha,
    }));

    const now = new Date();
    const updatedRepo = await db.transaction(async (tx) => {
      await tx.delete(codeChunks).where(eq(codeChunks.repoId, repoRecord.id));

      for (let i = 0; i < chunks.length; i += CHUNK_INSERT_BATCH_SIZE) {
        const batch = chunks.slice(i, i + CHUNK_INSERT_BATCH_SIZE);
        await tx.insert(codeChunks).values(
          batch.map((chunk, offset) => ({
            repoId: repoRecord.id,
            filePath: chunk.filePath,
            chunkIndex: chunk.chunkIndex,
            content: chunk.content,
            startChar: chunk.startChar,
            endChar: chunk.endChar,
            language: chunk.language,
            tokenEstimate: chunk.tokenEstimate,
            embedding: embeddings[i + offset],
          }))
        );
      }

      const [finalRepo] = await tx
        .update(repos)
        .set({
          status: "ready",
          errorMessage: null,
          summary: overview.summary,
          techStack: overview.techStack,
          entryPoints: overview.entryPoints,
          indexedFiles: indexedFileEntries,
          indexedFileCount: sourceFiles.length,
          chunkCount: chunks.length,
          indexedAt: now,
          updatedAt: now,
        })
        .where(eq(repos.id, repoRecord.id))
        .returning();

      return finalRepo;
    });

    const serialized = serializeRepo(updatedRepo);
    emit({
      stage: "ready",
      message: `Ready! Indexed ${sourceFiles.length} files (${chunks.length} chunks).`,
      progress: 100,
      cached: false,
      repo: serialized,
    });

    return { cached: false, repo: serialized };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to index repository.";
    await db
      .update(repos)
      .set({
        status: "failed",
        errorMessage: message,
        updatedAt: new Date(),
      })
      .where(eq(repos.id, repoRecord.id))
      .catch(() => {
        // Avoid masking original error
      });
    throw error;
  }
}

function getErrorPayload(error: unknown): { message: string; status: number } {
  if (error instanceof GitHubApiError || error instanceof IngestPipelineError) {
    return { message: error.message, status: error.status };
  }
  const message =
    error instanceof Error
      ? error.message
      : "Unexpected error during repository ingestion.";
  const isGeminiQuota =
    /quota|rate limit|429|resource_exhausted/i.test(message);
  return {
    message,
    status: isGeminiQuota ? 429 : 500,
  };
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const repoId = searchParams.get("repoId");
    const rawUrl = searchParams.get("url");

    const db = getDb();

    if (repoId) {
      const uuidCheck = z.string().uuid().safeParse(repoId);
      if (!uuidCheck.success) {
        return NextResponse.json(
          { error: "Invalid repoId parameter." },
          { status: 400 }
        );
      }
      const [repo] = await db
        .select()
        .from(repos)
        .where(eq(repos.id, repoId))
        .limit(1);

      if (!repo) {
        return NextResponse.json(
          { error: "Repository not found." },
          { status: 404 }
        );
      }
      return NextResponse.json({ repo: serializeRepo(repo) });
    }

    if (rawUrl) {
      const parsed = parseGitHubUrl(rawUrl);
      const [repo] = await db
        .select()
        .from(repos)
        .where(and(eq(repos.owner, parsed.owner), eq(repos.name, parsed.name)))
        .limit(1);

      if (!repo) {
        return NextResponse.json(
          { error: "Repository has not been indexed yet." },
          { status: 404 }
        );
      }
      return NextResponse.json({ repo: serializeRepo(repo) });
    }

    const recentRepos = await db.select().from(repos).limit(20);
    return NextResponse.json({
      repos: recentRepos.map(serializeRepo),
    });
  } catch (error) {
    const { message, status } = getErrorPayload(error);
    return NextResponse.json({ error: message }, { status });
  }
}

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const parsedBody = ingestBodySchema.safeParse(body);
  if (!parsedBody.success) {
    return NextResponse.json(
      {
        error:
          parsedBody.error.issues[0]?.message ||
          "Please provide a valid GitHub repository URL.",
      },
      { status: 400 }
    );
  }

  const wantsStream =
    parsedBody.data.stream ||
    (req.headers.get("accept")?.includes("application/x-ndjson") ?? false);

  if (wantsStream) {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const emit = (event: IngestProgressEvent) => {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        };

        try {
          await runIngestion({
            url: parsedBody.data.url,
            force: parsedBody.data.force,
            emit,
          });
        } catch (error) {
          const { message, status } = getErrorPayload(error);
          emit({
            stage: "error",
            message,
            progress: 100,
            error: message,
            status,
          });
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  }

  try {
    const result = await runIngestion({
      url: parsedBody.data.url,
      force: parsedBody.data.force,
      emit: () => {},
    });
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    const { message, status } = getErrorPayload(error);
    return NextResponse.json({ error: message }, { status });
  }
}
