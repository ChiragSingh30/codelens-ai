import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { codeChunks, getDb, repos } from "@/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface DetectedImportEdge {
  source: string;
  target: string;
}

function resolveImportPath(
  sourceFile: string,
  specifier: string,
  indexedSet: Set<string>
): string | null {
  const clean = specifier.replace(/\.(js|jsx|ts|tsx|mjs|cjs)$/, "");
  const candidates: string[] = [];

  if (specifier.startsWith("@/")) {
    const rest = clean.slice(2);
    candidates.push(`src/${rest}`, rest);
  } else if (specifier.startsWith("./") || specifier.startsWith("../")) {
    const parts = sourceFile.split("/");
    parts.pop(); // directory
    const segs = clean.split("/");
    for (const seg of segs) {
      if (seg === ".") continue;
      if (seg === "..") parts.pop();
      else parts.push(seg);
    }
    candidates.push(parts.join("/"));
  } else {
    return null;
  }

  const extensions = [
    "",
    ".ts",
    ".tsx",
    ".js",
    ".jsx",
    ".mjs",
    ".cjs",
    "/index.ts",
    "/index.tsx",
    "/index.js",
    "/index.jsx",
  ];

  for (const base of candidates) {
    for (const ext of extensions) {
      const candidate = `${base}${ext}`;
      if (indexedSet.has(candidate) && candidate !== sourceFile) {
        return candidate;
      }
    }
  }
  return null;
}

const IMPORT_REGEX =
  /(?:import\s+(?:[\s\S]*?\s+from\s+)?|export\s+(?:[\s\S]*?\s+from\s+)?|require\s*\(\s*)["']([^"']+)["']/g;

/**
 * GET /api/repos/:id/graph
 * Read-only endpoint that extracts real relative/alias import edges
 * between indexed files for the interactive Architecture Flow canvas.
 */
export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const check = z.string().uuid().safeParse(id);
    if (!check.success) {
      return NextResponse.json(
        { error: "Invalid repository ID." },
        { status: 400 }
      );
    }

    const db = getDb();
    const [repo] = await db
      .select({
        id: repos.id,
        indexedFiles: repos.indexedFiles,
        entryPoints: repos.entryPoints,
      })
      .from(repos)
      .where(eq(repos.id, check.data))
      .limit(1);

    if (!repo) {
      return NextResponse.json(
        { error: "Repository not found." },
        { status: 404 }
      );
    }

    const files = repo.indexedFiles ?? [];
    const indexedSet = new Set(files.map((f) => f.path));

    const chunks = await db
      .select({
        filePath: codeChunks.filePath,
        content: codeChunks.content,
      })
      .from(codeChunks)
      .where(eq(codeChunks.repoId, repo.id));

    const edgeSet = new Set<string>();
    const edges: DetectedImportEdge[] = [];

    for (const chunk of chunks) {
      let match: RegExpExecArray | null;
      IMPORT_REGEX.lastIndex = 0;
      while ((match = IMPORT_REGEX.exec(chunk.content)) !== null) {
        const spec = match[1];
        if (!spec) continue;
        const target = resolveImportPath(chunk.filePath, spec, indexedSet);
        if (!target) continue;
        const key = `${chunk.filePath}->${target}`;
        if (edgeSet.has(key)) continue;
        edgeSet.add(key);
        edges.push({ source: chunk.filePath, target });
      }
    }

    return NextResponse.json({
      files,
      entryPoints: repo.entryPoints ?? [],
      edges,
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Failed to compute repository graph.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
