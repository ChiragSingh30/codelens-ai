import { NextRequest, NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { streamText } from "ai";
import { z } from "zod";
import { chatMessages, getDb, repos, type CodeCitation } from "@/db";
import { CHAT_MODEL, getGoogleProvider } from "@/lib/ai";
import {
  buildRagSystemPrompt,
  extractCitations,
  retrieveRelevantChunks,
} from "@/lib/rag";

export const runtime = "nodejs";
export const maxDuration = 60;

const messagePartSchema = z.object({
  type: z.string(),
  text: z.string().optional(),
});

const incomingMessageSchema = z.object({
  role: z.enum(["user", "assistant", "system"]),
  content: z.string().optional(),
  parts: z.array(messagePartSchema).optional(),
});

const chatBodySchema = z.object({
  repoId: z.string().uuid("A valid repoId UUID is required."),
  messages: z
    .array(incomingMessageSchema)
    .min(1, "At least one message is required.")
    .optional(),
  question: z.string().min(1).optional(),
  topK: z.number().int().min(1).max(16).optional().default(8),
});

function extractMessageText(
  msg: z.infer<typeof incomingMessageSchema>
): string {
  if (typeof msg.content === "string" && msg.content.trim().length > 0) {
    return msg.content.trim();
  }
  if (Array.isArray(msg.parts)) {
    return msg.parts
      .filter((p) => p.type === "text" && typeof p.text === "string")
      .map((p) => p.text)
      .join("")
      .trim();
  }
  return "";
}

function encodeCitationsHeader(citations: CodeCitation[]): string {
  // Keep header compact and ASCII-safe for HTTP headers
  const json = JSON.stringify(citations.slice(0, 12));
  return Buffer.from(json, "utf8").toString("base64");
}

export async function GET(req: NextRequest) {
  try {
    const repoId = new URL(req.url).searchParams.get("repoId");
    const check = z.string().uuid().safeParse(repoId);
    if (!check.success) {
      return NextResponse.json(
        { error: "A valid repoId query parameter is required." },
        { status: 400 }
      );
    }

    const db = getDb();
    const rows = await db
      .select({
        id: chatMessages.id,
        role: chatMessages.role,
        content: chatMessages.content,
        citations: chatMessages.citations,
        createdAt: chatMessages.createdAt,
      })
      .from(chatMessages)
      .where(eq(chatMessages.repoId, check.data))
      .orderBy(asc(chatMessages.createdAt));

    return NextResponse.json({
      messages: rows.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load chat history.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const repoId = new URL(req.url).searchParams.get("repoId");
    const check = z.string().uuid().safeParse(repoId);
    if (!check.success) {
      return NextResponse.json(
        { error: "A valid repoId query parameter is required." },
        { status: 400 }
      );
    }

    const db = getDb();
    await db.delete(chatMessages).where(eq(chatMessages.repoId, check.data));

    return NextResponse.json({ cleared: true });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to clear chat history.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const parsed = chatBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ||
          "Please provide a valid repoId and message.",
      },
      { status: 400 }
    );
  }

  const { repoId, topK } = parsed.data;
  const normalizedMessages = (parsed.data.messages ?? [])
    .map((m) => ({
      role: m.role,
      content: extractMessageText(m),
    }))
    .filter((m) => m.content.length > 0);

  if (parsed.data.question?.trim()) {
    normalizedMessages.push({
      role: "user",
      content: parsed.data.question.trim(),
    });
  }

  const latestUserMessage = [...normalizedMessages]
    .reverse()
    .find((m) => m.role === "user");

  if (!latestUserMessage) {
    return NextResponse.json(
      { error: "A non-empty user question is required." },
      { status: 400 }
    );
  }

  try {
    const db = getDb();

    // 1. Ensure repo exists and is indexed
    const [repo] = await db
      .select()
      .from(repos)
      .where(eq(repos.id, repoId))
      .limit(1);

    if (!repo) {
      return NextResponse.json(
        { error: "Repository not found. Please analyze the repository first." },
        { status: 404 }
      );
    }

    if (repo.status !== "ready") {
      return NextResponse.json(
        {
          error: `Repository is currently "${repo.status}" and not ready for chat yet.`,
        },
        { status: 409 }
      );
    }

    // 2. Semantic retrieval via pgvector cosine similarity search
    const retrievedChunks = await retrieveRelevantChunks({
      repoId: repo.id,
      query: latestUserMessage.content,
      topK,
    });
    const citations = extractCitations(retrievedChunks);

    // 3. Persist user message
    await db.insert(chatMessages).values({
      repoId: repo.id,
      role: "user",
      content: latestUserMessage.content,
      citations: [],
    });

    // 4. Stream grounded answer via Vercel AI SDK + Gemini
    const systemPrompt = buildRagSystemPrompt({
      repo,
      chunks: retrievedChunks,
    });

    const recentHistory = normalizedMessages
      .filter((m): m is { role: "user" | "assistant"; content: string } =>
        m.role === "user" || m.role === "assistant"
      )
      .slice(-12);

    const google = getGoogleProvider();
    const result = streamText({
      model: google(CHAT_MODEL),
      system: systemPrompt,
      messages: recentHistory,
      temperature: 0.2,
      onFinish: async ({ text }) => {
        if (!text.trim()) return;
        try {
          await db.insert(chatMessages).values({
            repoId: repo.id,
            role: "assistant",
            content: text,
            citations,
          });
        } catch {
          // Avoid failing an already-completed stream response
        }
      },
    });

    return result.toTextStreamResponse({
      headers: {
        "Cache-Control": "no-cache, no-transform",
        "X-CodeLens-Citations": encodeCitationsHeader(citations),
        "X-CodeLens-Model": CHAT_MODEL,
      },
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Unexpected error while answering your question.";
    const isQuota = /quota|rate limit|429|resource_exhausted/i.test(message);
    return NextResponse.json(
      { error: message },
      { status: isQuota ? 429 : 500 }
    );
  }
}
