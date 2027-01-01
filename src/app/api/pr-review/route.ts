import { NextRequest, NextResponse } from "next/server";
import { streamText } from "ai";
import { z } from "zod";
import { CHAT_MODEL, getGoogleProvider } from "@/lib/ai";
import { createOctokit, GitHubApiError, parseGitHubUrl } from "@/lib/github";
import {
  buildPrReviewSystemPrompt,
  buildPrReviewUserPrompt,
  fetchPullRequestDiff,
  listOpenPullRequests,
  type PrReviewHeaderMeta,
} from "@/lib/pr-review";

export const runtime = "nodejs";
export const maxDuration = 60;

const reviewRequestSchema = z.object({
  url: z.string().min(1, "GitHub repository URL is required."),
  prNumber: z.coerce
    .number()
    .int("Pull Request number must be an integer.")
    .positive("Pull Request number must be a positive integer."),
});

function encodeMetaHeader(meta: PrReviewHeaderMeta): string {
  return Buffer.from(JSON.stringify(meta), "utf8").toString("base64");
}

function getErrorResponse(error: unknown) {
  if (error instanceof GitHubApiError) {
    return NextResponse.json(
      { error: error.message },
      { status: error.status }
    );
  }
  const message =
    error instanceof Error
      ? error.message
      : "Unexpected error while processing Pull Request review.";
  const isQuota = /quota|rate limit|429|resource_exhausted/i.test(message);
  return NextResponse.json(
    { error: message },
    { status: isQuota ? 429 : 500 }
  );
}

/**
 * GET /api/pr-review?url=https://github.com/owner/repo
 * Lists open Pull Requests for a public GitHub repository.
 */
export async function GET(req: NextRequest) {
  try {
    const rawUrl = new URL(req.url).searchParams.get("url") ?? "";
    const parsed = parseGitHubUrl(rawUrl);
    const octokit = createOctokit();
    const pulls = await listOpenPullRequests(octokit, parsed.owner, parsed.name);

    return NextResponse.json({
      owner: parsed.owner,
      name: parsed.name,
      url: parsed.url,
      pulls,
    });
  } catch (error) {
    return getErrorResponse(error);
  }
}

/**
 * POST /api/pr-review
 * Body: { url: string, prNumber: number }
 * Streams a structured AI code review with 4 Markdown sections:
 * Summary, Potential Bugs, Security/Performance Issues, Actionable Suggestions.
 */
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

  const parsedBody = reviewRequestSchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return NextResponse.json(
      {
        error:
          parsedBody.error.issues[0]?.message ||
          "Please provide a valid GitHub repository URL and PR number.",
      },
      { status: 400 }
    );
  }

  try {
    const repo = parseGitHubUrl(parsedBody.data.url);
    const octokit = createOctokit();

    const diff = await fetchPullRequestDiff(
      octokit,
      repo.owner,
      repo.name,
      parsedBody.data.prNumber
    );

    if (!diff.diffText.trim() || diff.reviewedFiles.length === 0) {
      return NextResponse.json(
        {
          error:
            "This Pull Request has no reviewable code changes (empty diff or only lockfiles, binaries, or generated files).",
          skippedFiles: diff.skippedFiles,
        },
        { status: 422 }
      );
    }

    const google = getGoogleProvider();
    const result = streamText({
      model: google(CHAT_MODEL),
      system: buildPrReviewSystemPrompt(),
      prompt: buildPrReviewUserPrompt({
        owner: repo.owner,
        repo: repo.name,
        diff,
      }),
      temperature: 0.2,
    });

    const headerMeta: PrReviewHeaderMeta = {
      prNumber: diff.pr.number,
      title: diff.pr.title,
      reviewedFileCount: diff.reviewedFiles.length,
      skippedFileCount: diff.skippedFiles.length,
      truncated: diff.truncated,
      reviewedFiles: diff.reviewedFiles.slice(0, 20),
    };

    return result.toTextStreamResponse({
      headers: {
        "Cache-Control": "no-cache, no-transform",
        "X-CodeLens-PR": encodeMetaHeader(headerMeta),
        "X-CodeLens-Model": CHAT_MODEL,
      },
    });
  } catch (error) {
    return getErrorResponse(error);
  }
}
