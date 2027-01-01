import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { embed, embedMany, generateText } from "ai";
import { z } from "zod";
import { EMBEDDING_DIMENSIONS } from "@/db/schema";
import { getGeminiApiKey } from "@/lib/env";
import type { FetchedSourceFile } from "@/lib/github";

/**
 * Google deprecated `gemini-2.5-flash` for new keys in favor of `gemini-3.5-flash-lite`.
 * Override via `GEMINI_CHAT_MODEL` if your account has access to another model.
 */
export const CHAT_MODEL =
  process.env.GEMINI_CHAT_MODEL?.trim() || "gemini-3.5-flash-lite";
/**
 * Google retired `text-embedding-004` in favor of `gemini-embedding-001`.
 * We pass `outputDimensionality: 768` so vectors match `vector(768)` in pgvector.
 */
export const EMBEDDING_MODEL =
  process.env.GEMINI_EMBEDDING_MODEL?.trim() || "gemini-embedding-001";

const EMBEDDING_BATCH_SIZE = 50;

export function getGoogleProvider() {
  return createGoogleGenerativeAI({
    apiKey: getGeminiApiKey(),
  });
}

export async function embedDocuments(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const google = getGoogleProvider();
  const model = google.embedding(EMBEDDING_MODEL);
  const allEmbeddings: number[][] = [];

  for (let i = 0; i < texts.length; i += EMBEDDING_BATCH_SIZE) {
    const batch = texts.slice(i, i + EMBEDDING_BATCH_SIZE);
    const { embeddings } = await embedMany({
      model,
      values: batch,
      maxParallelCalls: 2,
      providerOptions: {
        google: {
          outputDimensionality: EMBEDDING_DIMENSIONS,
          taskType: "RETRIEVAL_DOCUMENT",
        },
      },
    });
    allEmbeddings.push(...embeddings);
  }

  return allEmbeddings;
}

export async function embedQuery(query: string): Promise<number[]> {
  const google = getGoogleProvider();
  const { embedding } = await embed({
    model: google.embedding(EMBEDDING_MODEL),
    value: query,
    providerOptions: {
      google: {
        outputDimensionality: EMBEDDING_DIMENSIONS,
        taskType: "RETRIEVAL_QUERY",
      },
    },
  });
  return embedding;
}

const architectureOverviewSchema = z.object({
  summary: z.string().min(1),
  techStack: z.array(z.string()).default([]),
  entryPoints: z.array(z.string()).default([]),
});

export type ArchitectureOverview = z.infer<typeof architectureOverviewSchema>;

function buildFallbackOverview(params: {
  owner: string;
  name: string;
  description: string | null;
  language: string | null;
  files: FetchedSourceFile[];
}): ArchitectureOverview {
  const languages = Array.from(
    new Set(
      [
        params.language,
        ...params.files.map((f) => f.language),
      ].filter((v): v is string => Boolean(v && v !== "text" && v !== "markdown"))
    )
  ).slice(0, 6);

  const entryPoints = params.files
    .map((f) => f.path)
    .filter((p) =>
      /(^|\/)(index|main|app|server|layout|page)\.[a-z0-9]+$/i.test(p)
    )
    .slice(0, 6);

  return {
    summary:
      params.description ||
      `${params.owner}/${params.name} contains ${params.files.length} indexed core source files ready for codebase Q&A and PR review.`,
    techStack: languages,
    entryPoints:
      entryPoints.length > 0
        ? entryPoints
        : params.files.slice(0, 5).map((f) => f.path),
  };
}

function extractJsonObject(raw: string): string | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return null;
}

export async function generateArchitectureOverview(params: {
  owner: string;
  name: string;
  description: string | null;
  language: string | null;
  files: FetchedSourceFile[];
}): Promise<ArchitectureOverview> {
  const filePaths = params.files.map((f) => f.path);
  const allowedPaths = new Set(filePaths);

  const readmeFile = params.files.find(
    (f) => f.path.toLowerCase() === "readme.md"
  );
  const manifestFile = params.files.find((f) =>
    ["package.json", "pyproject.toml", "go.mod", "cargo.toml"].includes(
      f.path.toLowerCase()
    )
  );

  const sampleSnippets = params.files
    .filter((f) => f !== readmeFile && f !== manifestFile)
    .slice(0, 6)
    .map((f) => `--- ${f.path} ---\n${f.content.slice(0, 600)}`)
    .join("\n\n");

  const prompt = [
    `Analyze the GitHub repository "${params.owner}/${params.name}".`,
    params.description ? `Description: ${params.description}` : "",
    params.language ? `Primary language: ${params.language}` : "",
    "",
    `Indexed files (${filePaths.length}):`,
    filePaths.map((p) => `- ${p}`).join("\n"),
    "",
    readmeFile ? `README.md (excerpt):\n${readmeFile.content.slice(0, 2000)}\n` : "",
    manifestFile
      ? `${manifestFile.path} (excerpt):\n${manifestFile.content.slice(0, 2000)}\n`
      : "",
    sampleSnippets ? `Sample source excerpts:\n${sampleSnippets}\n` : "",
    "Respond ONLY with valid JSON matching this exact shape (no markdown fences needed):",
    `{"summary":"Concise 2-4 sentence architectural overview describing what the project does and how its modules fit together.","techStack":["Tech1","Tech2"],"entryPoints":["exact/path/from/list.ts"]}`,
    "Rules:",
    "- techStack: max 10 concise items (frameworks, runtimes, DBs, key libraries).",
    "- entryPoints: 3-6 exact file paths taken strictly from the Indexed files list above.",
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const google = getGoogleProvider();
    const { text } = await generateText({
      model: google(CHAT_MODEL),
      prompt,
      temperature: 0.2,
    });

    const jsonStr = extractJsonObject(text);
    if (!jsonStr) {
      return buildFallbackOverview(params);
    }

    const parsed = architectureOverviewSchema.safeParse(JSON.parse(jsonStr));
    if (!parsed.success) {
      return buildFallbackOverview(params);
    }

    return {
      summary: parsed.data.summary.trim(),
      techStack: Array.from(new Set(parsed.data.techStack)).slice(0, 10),
      entryPoints: parsed.data.entryPoints
        .filter((p) => allowedPaths.has(p))
        .slice(0, 6),
    };
  } catch {
    return buildFallbackOverview(params);
  }
}
