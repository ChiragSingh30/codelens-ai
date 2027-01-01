import type { Octokit } from "@octokit/rest";
import {
  GitHubApiError,
  mapGitHubError,
  shouldIgnorePath,
} from "@/lib/github";

export const MAX_OPEN_PRS = 25;
export const MAX_PR_FILES = 50;
export const MAX_FILE_PATCH_CHARS = 4_000;
export const MAX_TOTAL_DIFF_CHARS = 28_000;

export interface PullRequestSummary {
  number: number;
  title: string;
  author: string;
  authorAvatarUrl: string | null;
  htmlUrl: string;
  state: string;
  draft: boolean;
  headRef: string;
  baseRef: string;
  labels: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PullRequestDetails extends PullRequestSummary {
  body: string | null;
  additions: number;
  deletions: number;
  changedFiles: number;
}

export interface FilteredPullRequestDiff {
  pr: PullRequestDetails;
  diffText: string;
  reviewedFiles: string[];
  skippedFiles: string[];
  truncated: boolean;
}

export interface PrReviewHeaderMeta {
  prNumber: number;
  title: string;
  reviewedFileCount: number;
  skippedFileCount: number;
  truncated: boolean;
  reviewedFiles: string[];
}

export async function listOpenPullRequests(
  octokit: Octokit,
  owner: string,
  repo: string
): Promise<PullRequestSummary[]> {
  try {
    const { data } = await octokit.rest.pulls.list({
      owner,
      repo,
      state: "open",
      sort: "updated",
      direction: "desc",
      per_page: MAX_OPEN_PRS,
    });

    return data.map((pr) => ({
      number: pr.number,
      title: pr.title,
      author: pr.user?.login ?? "unknown",
      authorAvatarUrl: pr.user?.avatar_url ?? null,
      htmlUrl: pr.html_url,
      state: pr.state,
      draft: Boolean(pr.draft),
      headRef: pr.head.ref,
      baseRef: pr.base.ref,
      labels: pr.labels
        .map((label) => (typeof label === "string" ? label : label.name ?? ""))
        .filter(Boolean),
      createdAt: pr.created_at,
      updatedAt: pr.updated_at,
    }));
  } catch (error) {
    throw mapGitHubError(error);
  }
}

export async function fetchPullRequestDiff(
  octokit: Octokit,
  owner: string,
  repo: string,
  prNumber: number
): Promise<FilteredPullRequestDiff> {
  if (!Number.isInteger(prNumber) || prNumber <= 0) {
    throw new GitHubApiError("Pull Request number must be a positive integer.", 400);
  }

  let prData;
  let filesData;
  try {
    const [prRes, filesRes] = await Promise.all([
      octokit.rest.pulls.get({
        owner,
        repo,
        pull_number: prNumber,
      }),
      octokit.rest.pulls.listFiles({
        owner,
        repo,
        pull_number: prNumber,
        per_page: MAX_PR_FILES,
      }),
    ]);
    prData = prRes.data;
    filesData = filesRes.data;
  } catch (error) {
    const mapped = mapGitHubError(error);
    if (mapped.status === 404) {
      throw new GitHubApiError(
        `Pull Request #${prNumber} was not found in ${owner}/${repo} (or the repository is private).`,
        404
      );
    }
    throw mapped;
  }

  if (prData.base.repo?.private) {
    throw new GitHubApiError(
      "Private repositories are not supported. Please provide a public GitHub repo URL.",
      403
    );
  }

  const pr: PullRequestDetails = {
    number: prData.number,
    title: prData.title,
    body: prData.body ?? null,
    author: prData.user?.login ?? "unknown",
    authorAvatarUrl: prData.user?.avatar_url ?? null,
    htmlUrl: prData.html_url,
    state: prData.state,
    draft: Boolean(prData.draft),
    headRef: prData.head.ref,
    baseRef: prData.base.ref,
    labels: prData.labels
      .map((label) => (typeof label === "string" ? label : label.name ?? ""))
      .filter(Boolean),
    additions: prData.additions,
    deletions: prData.deletions,
    changedFiles: prData.changed_files,
    createdAt: prData.created_at,
    updatedAt: prData.updated_at,
  };

  const reviewedFiles: string[] = [];
  const skippedFiles: string[] = [];
  const sections: string[] = [];
  let totalChars = 0;
  let truncated = prData.changed_files > MAX_PR_FILES;

  for (const file of filesData) {
    const filename = file.filename;

    // Skip ignored directories, lockfiles, binaries, generated/minified files, and missing patches
    if (shouldIgnorePath(filename) || !file.patch || !file.patch.trim()) {
      skippedFiles.push(filename);
      continue;
    }

    if (totalChars >= MAX_TOTAL_DIFF_CHARS) {
      skippedFiles.push(filename);
      truncated = true;
      continue;
    }

    let patch = file.patch;
    let fileTruncated = false;

    if (patch.length > MAX_FILE_PATCH_CHARS) {
      patch = `${patch.slice(0, MAX_FILE_PATCH_CHARS)}\n... [file diff truncated]`;
      fileTruncated = true;
      truncated = true;
    }

    const header = `### File: ${filename} (${file.status}, +${file.additions}/-${file.deletions})`;
    const block = `${header}\n\`\`\`diff\n${patch}\n\`\`\``;

    if (totalChars + block.length > MAX_TOTAL_DIFF_CHARS) {
      const remaining = MAX_TOTAL_DIFF_CHARS - totalChars - header.length - 64;
      if (remaining > 400) {
        const slicedPatch = `${file.patch.slice(0, remaining)}\n... [diff truncated due to size limit]`;
        sections.push(`${header}\n\`\`\`diff\n${slicedPatch}\n\`\`\``);
        reviewedFiles.push(filename);
        totalChars = MAX_TOTAL_DIFF_CHARS;
      } else {
        skippedFiles.push(filename);
      }
      truncated = true;
      continue;
    }

    sections.push(block);
    reviewedFiles.push(filename);
    totalChars += block.length + (fileTruncated ? 0 : 2);
  }

  return {
    pr,
    diffText: sections.join("\n\n"),
    reviewedFiles,
    skippedFiles,
    truncated,
  };
}

export function buildPrReviewSystemPrompt(): string {
  return [
    "You are CodeLens AI, a principal software engineer performing an automated Pull Request code review.",
    "Carefully analyze the provided git diff and PR context. Be concrete, accurate, and cite exact file paths (e.g., `src/app/page.tsx`) and changed functions/lines whenever possible.",
    "",
    "You MUST format your response in Markdown with these EXACT 4 top-level `##` headings in this exact order:",
    "",
    "## Summary",
    "Briefly explain what this PR changes, the affected modules, and overall risk level (Low / Medium / High).",
    "",
    "## Potential Bugs",
    "List concrete bugs, edge cases, race conditions, null/undefined risks, broken error handling, or logic regressions introduced by the diff. If none are found, state that explicitly.",
    "",
    "## Security/Performance Issues",
    "Identify security vulnerabilities (injection, auth gaps, secret exposure, unsafe input handling, XSS/SSRF) and performance bottlenecks (N+1 queries, unnecessary re-renders, blocking I/O, missing limits/caching). If none are found, state that explicitly.",
    "",
    "## Actionable Suggestions",
    "Provide prioritized, specific improvements with short fenced code examples where helpful (cleanliness, types, tests, maintainability).",
    "",
    "Rules:",
    "- Only flag issues supported by the provided diff—do not fabricate code that isn't shown.",
    "- If part of the diff was truncated or files were skipped, briefly note that in Summary.",
    "- Keep feedback sharp, constructive, and easy for a developer to scan.",
  ].join("\n");
}

export function buildPrReviewUserPrompt(params: {
  owner: string;
  repo: string;
  diff: FilteredPullRequestDiff;
}): string {
  const { owner, repo, diff } = params;
  const { pr, diffText, reviewedFiles, skippedFiles, truncated } = diff;

  return [
    `Repository: ${owner}/${repo}`,
    `Pull Request: #${pr.number} — ${pr.title}`,
    `Author: @${pr.author} | Branch: ${pr.headRef} -> ${pr.baseRef} | Draft: ${pr.draft ? "Yes" : "No"}`,
    `Stats: +${pr.additions} / -${pr.deletions} across ${pr.changedFiles} changed file(s)`,
    pr.body?.trim() ? `\nPR Description:\n${pr.body.trim().slice(0, 2_000)}` : "",
    `\nReviewed files (${reviewedFiles.length}): ${reviewedFiles.join(", ")}`,
    skippedFiles.length > 0
      ? `Skipped files (${skippedFiles.length}): ${skippedFiles.slice(0, 20).join(", ")}${skippedFiles.length > 20 ? ", ..." : ""}`
      : "",
    truncated
      ? "Note: The diff was truncated to stay within review token limits."
      : "",
    "",
    "DIFF:",
    diffText,
  ]
    .filter(Boolean)
    .join("\n");
}
