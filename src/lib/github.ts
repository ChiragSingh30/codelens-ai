import { Octokit } from "@octokit/rest";
import { getGithubToken } from "@/lib/env";
import type { IndexedFileEntry } from "@/db/schema";

export const MAX_FILE_SIZE_BYTES = 100 * 1024; // 100KB
export const MAX_INDEXED_FILES = 45;

const IGNORED_DIRECTORIES = new Set([
  "node_modules",
  ".git",
  ".github",
  "dist",
  "build",
  "out",
  ".next",
  ".nuxt",
  ".svelte-kit",
  ".turbo",
  ".vercel",
  ".cache",
  "coverage",
  "vendor",
  "target",
  "__pycache__",
  ".pytest_cache",
  ".mypy_cache",
  ".venv",
  "venv",
  "env",
  ".idea",
  ".vscode",
  "storybook-static",
  "public",
  "assets",
  "static",
  "images",
  "img",
  "fonts",
]);

const IGNORED_FILENAMES = new Set([
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lock",
  "bun.lockb",
  "cargo.lock",
  "poetry.lock",
  "pipfile.lock",
  "composer.lock",
  "gemfile.lock",
  "go.sum",
  "tsconfig.tsbuildinfo",
  "next-env.d.ts",
  ".ds_store",
  "license",
  "license.md",
  "license.txt",
  "changelog.md",
  "contributing.md",
  "code_of_conduct.md",
  ".gitignore",
  ".eslintrc.json",
  ".prettierrc",
]);

const IGNORED_EXTENSIONS = new Set([
  ".lock",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".svg",
  ".ico",
  ".bmp",
  ".tiff",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
  ".eot",
  ".mp3",
  ".mp4",
  ".wav",
  ".webm",
  ".mov",
  ".pdf",
  ".zip",
  ".tar",
  ".gz",
  ".rar",
  ".7z",
  ".exe",
  ".dll",
  ".so",
  ".dylib",
  ".bin",
  ".wasm",
  ".map",
  ".snap",
  ".sqlite",
  ".db",
  ".pyc",
  ".class",
  ".jar",
]);

const EXTENSION_LANGUAGE_MAP: Record<string, string> = {
  ".ts": "typescript",
  ".tsx": "tsx",
  ".js": "javascript",
  ".jsx": "jsx",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".py": "python",
  ".go": "go",
  ".rs": "rust",
  ".java": "java",
  ".kt": "kotlin",
  ".kts": "kotlin",
  ".rb": "ruby",
  ".php": "php",
  ".c": "c",
  ".h": "c",
  ".cpp": "cpp",
  ".hpp": "cpp",
  ".cc": "cpp",
  ".cs": "csharp",
  ".swift": "swift",
  ".scala": "scala",
  ".sql": "sql",
  ".prisma": "prisma",
  ".graphql": "graphql",
  ".gql": "graphql",
  ".md": "markdown",
  ".mdx": "mdx",
  ".json": "json",
  ".yaml": "yaml",
  ".yml": "yaml",
  ".toml": "toml",
  ".css": "css",
  ".scss": "scss",
  ".html": "html",
  ".vue": "vue",
  ".svelte": "svelte",
  ".astro": "astro",
  ".sh": "bash",
};

const CORE_CONFIG_FILES = new Set([
  "package.json",
  "tsconfig.json",
  "next.config.ts",
  "next.config.mjs",
  "next.config.js",
  "vite.config.ts",
  "vite.config.js",
  "drizzle.config.ts",
  "pyproject.toml",
  "requirements.txt",
  "go.mod",
  "cargo.toml",
  "gemfile",
  "composer.json",
  "pom.xml",
  "build.gradle",
  "docker-compose.yml",
  "docker-compose.yaml",
  "dockerfile",
]);

export interface ParsedGitHubRepo {
  owner: string;
  name: string;
  url: string;
}

export interface GitHubTreeCandidate {
  path: string;
  sha: string;
  size: number;
  language: string;
  score: number;
}

export interface FetchedSourceFile extends IndexedFileEntry {
  content: string;
}

export interface GitHubRepoMetadata {
  owner: string;
  name: string;
  url: string;
  defaultBranch: string;
  description: string | null;
  language: string | null;
  stars: number;
  isPrivate: boolean;
  commitSha: string | null;
}

export class GitHubApiError extends Error {
  status: number;

  constructor(message: string, status = 502) {
    super(message);
    this.name = "GitHubApiError";
    this.status = status;
  }
}

export function createOctokit(): Octokit {
  const token = getGithubToken();
  return new Octokit({
    ...(token ? { auth: token } : {}),
    userAgent: "CodeLens-AI/0.1.0",
  });
}

export function parseGitHubUrl(rawInput: string): ParsedGitHubRepo {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new GitHubApiError("Please enter a GitHub repository URL.", 400);
  }

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    if (/^(www\.)?github\.com\//i.test(candidate)) {
      candidate = `https://${candidate}`;
    } else if (/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(candidate)) {
      candidate = `https://github.com/${candidate}`;
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new GitHubApiError(
      "Invalid URL format. Example: https://github.com/owner/repo",
      400
    );
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== "github.com" && host !== "www.github.com") {
    throw new GitHubApiError(
      "Only public GitHub URLs (github.com/owner/repo) are supported.",
      400
    );
  }

  const segments = parsed.pathname
    .split("/")
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length < 2) {
    throw new GitHubApiError(
      "GitHub URL must include both owner and repository name (e.g., https://github.com/owner/repo).",
      400
    );
  }

  const owner = segments[0].toLowerCase();
  const name = segments[1].replace(/\.git$/i, "").toLowerCase();
  const validName = /^[a-z0-9._-]+$/;

  if (!validName.test(owner) || !validName.test(name)) {
    throw new GitHubApiError("Invalid GitHub owner or repository name.", 400);
  }

  return {
    owner,
    name,
    url: `https://github.com/${owner}/${name}`,
  };
}

export function mapGitHubError(error: unknown): GitHubApiError {
  if (error instanceof GitHubApiError) {
    return error;
  }

  const err = error as {
    status?: number;
    message?: string;
    response?: {
      status?: number;
      headers?: Record<string, string | undefined>;
    };
  };

  const status = err.status ?? err.response?.status ?? 500;
  const remaining = err.response?.headers?.["x-ratelimit-remaining"];
  const resetHeader = err.response?.headers?.["x-ratelimit-reset"];

  if (status === 429 || (status === 403 && remaining === "0")) {
    let resetNote = "";
    if (resetHeader) {
      const resetMs = Number(resetHeader) * 1000;
      const mins = Math.max(1, Math.ceil((resetMs - Date.now()) / 60000));
      resetNote = ` Try again in ~${mins} minute${mins === 1 ? "" : "s"}.`;
    }
    return new GitHubApiError(
      `GitHub API rate limit exceeded.${resetNote} Add a GITHUB_TOKEN in .env.local for 5,000 req/hr.`,
      429
    );
  }

  if (status === 404) {
    return new GitHubApiError(
      "Repository not found. Make sure it exists and is public.",
      404
    );
  }

  if (status === 403) {
    return new GitHubApiError(
      "Access denied by GitHub. This repository may be private or restricted.",
      403
    );
  }

  if (status === 401) {
    return new GitHubApiError(
      "Invalid GitHub token. Check GITHUB_TOKEN in your .env.local file.",
      401
    );
  }

  return new GitHubApiError(
    err.message || "Unexpected error while communicating with GitHub API.",
    status >= 400 && status < 600 ? status : 502
  );
}

export function getFileExtension(path: string): string {
  const filename = path.split("/").pop()?.toLowerCase() ?? "";
  const dotIdx = filename.lastIndexOf(".");
  if (dotIdx <= 0) return "";
  return filename.slice(dotIdx);
}

export function detectLanguage(path: string): string {
  const lower = path.toLowerCase();
  const filename = lower.split("/").pop() ?? "";
  if (filename === "dockerfile") return "dockerfile";
  const ext = getFileExtension(lower);
  return EXTENSION_LANGUAGE_MAP[ext] ?? "text";
}

function scoreFilePath(path: string, size: number): number {
  const lower = path.toLowerCase();
  const parts = lower.split("/");
  const filename = parts[parts.length - 1] ?? "";
  const depth = parts.length - 1;
  const ext = getFileExtension(filename);

  let score = 0;

  // High priority for README & root configs
  if (filename === "readme.md" && depth === 0) score += 120;
  else if (CORE_CONFIG_FILES.has(filename) && depth <= 1) score += 95;
  else if (filename === "schema.prisma" || filename.includes("schema.ts")) score += 85;

  // Source directories
  if (lower.startsWith("src/") || lower.startsWith("app/") || lower.startsWith("lib/")) {
    score += 35;
  } else if (lower.startsWith("packages/") || lower.startsWith("server/") || lower.startsWith("api/")) {
    score += 25;
  }

  // Entry-point filenames
  if (
    /^(index|main|app|server|layout|page|route|router|client|db|config|middleware|auth)\.[a-z0-9]+$/.test(
      filename
    )
  ) {
    score += 30;
  }

  // Core programming languages slightly over markdown/config
  if ([".ts", ".tsx", ".js", ".jsx", ".py", ".go", ".rs", ".java", ".sql"].includes(ext)) {
    score += 22;
  } else if ([".vue", ".svelte", ".astro", ".rb", ".php", ".cs", ".cpp", ".c", ".kt"].includes(ext)) {
    score += 18;
  } else if (ext === ".md" || ext === ".mdx") {
    score += filename === "readme.md" ? 20 : -5;
  } else if ([".css", ".scss", ".html"].includes(ext)) {
    score += 5;
  } else if ([".json", ".yaml", ".yml", ".toml"].includes(ext)) {
    score += CORE_CONFIG_FILES.has(filename) ? 10 : -15;
  }

  // Deprioritize tests, stories, examples, docs, mocks
  if (
    /(^|\/)(__tests__|tests?|spec|__mocks__|mocks?|fixtures?|examples?|samples?|e2e|cypress|playwright|docs?|benchmarks?|scripts?)(\/|$)/.test(
      lower
    ) ||
    /\.(test|spec|stories)\.[a-z0-9]+$/.test(filename)
  ) {
    score -= 45;
  }

  // Slightly favor shallower files and moderately sized source files
  score -= depth * 4;
  if (size >= 200 && size <= 20_000) score += 8;
  else if (size < 80) score -= 20;
  else if (size > 50_000) score -= 12;

  return score;
}

export function shouldIgnorePath(path: string, size?: number): boolean {
  if (!path) return true;
  if (typeof size === "number" && (size <= 0 || size > MAX_FILE_SIZE_BYTES)) {
    return true;
  }

  const lower = path.toLowerCase();
  const segments = lower.split("/");
  const filename = segments[segments.length - 1] ?? "";

  // Check directory segments (exclude filename)
  for (let i = 0; i < segments.length - 1; i++) {
    if (IGNORED_DIRECTORIES.has(segments[i])) {
      return true;
    }
  }

  if (IGNORED_FILENAMES.has(filename)) return true;
  if (filename.endsWith(".min.js") || filename.endsWith(".min.css")) return true;
  if (filename.endsWith(".d.ts")) return true;
  if (filename.endsWith(".lock") || filename.includes(".lock.")) return true;

  // Ignore dotfiles except useful configs
  if (
    filename.startsWith(".") &&
    filename !== ".env.example" &&
    filename !== ".env.sample"
  ) {
    return true;
  }

  const ext = getFileExtension(filename);
  if (ext && IGNORED_EXTENSIONS.has(ext)) return true;

  if (filename === "dockerfile") return false;
  if (filename === ".env.example" || filename === ".env.sample") return false;

  // Allow only known text/code/doc extensions
  if (!ext || !(ext in EXTENSION_LANGUAGE_MAP)) {
    return true;
  }

  return false;
}

export function filterAndPrioritizeFiles(
  treeItems: Array<{ path?: string; type?: string; sha?: string; size?: number }>,
  limit = MAX_INDEXED_FILES
): GitHubTreeCandidate[] {
  const candidates: GitHubTreeCandidate[] = [];

  for (const item of treeItems) {
    if (item.type !== "blob" || !item.path || !item.sha) continue;
    const size = item.size ?? 0;
    if (shouldIgnorePath(item.path, size)) continue;

    candidates.push({
      path: item.path,
      sha: item.sha,
      size,
      language: detectLanguage(item.path),
      score: scoreFilePath(item.path, size),
    });
  }

  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.path.localeCompare(b.path);
  });

  return candidates.slice(0, limit);
}

export async function fetchRepoMetadata(
  octokit: Octokit,
  owner: string,
  name: string
): Promise<GitHubRepoMetadata> {
  try {
    const { data } = await octokit.rest.repos.get({ owner, repo: name });

    if (data.private) {
      throw new GitHubApiError(
        "Private repositories are not supported. Please provide a public GitHub repo URL.",
        403
      );
    }

    let commitSha: string | null = null;
    try {
      const refRes = await octokit.rest.repos.getBranch({
        owner,
        repo: name,
        branch: data.default_branch,
      });
      commitSha = refRes.data.commit.sha;
    } catch {
      // Non-fatal; repository may be empty or branch lookup failed
    }

    return {
      owner: data.owner.login.toLowerCase(),
      name: data.name.toLowerCase(),
      url: `https://github.com/${data.owner.login.toLowerCase()}/${data.name.toLowerCase()}`,
      defaultBranch: data.default_branch,
      description: data.description ?? null,
      language: data.language ?? null,
      stars: data.stargazers_count ?? 0,
      isPrivate: data.private,
      commitSha,
    };
  } catch (error) {
    throw mapGitHubError(error);
  }
}

export async function fetchRepoTree(
  octokit: Octokit,
  owner: string,
  name: string,
  branch: string
) {
  try {
    const { data } = await octokit.rest.git.getTree({
      owner,
      repo: name,
      tree_sha: branch,
      recursive: "1",
    });
    return {
      tree: data.tree,
      truncated: Boolean(data.truncated),
    };
  } catch (error) {
    throw mapGitHubError(error);
  }
}

export async function fetchFilesContents(
  octokit: Octokit,
  owner: string,
  name: string,
  candidates: GitHubTreeCandidate[],
  concurrency = 8
): Promise<FetchedSourceFile[]> {
  const results: FetchedSourceFile[] = [];

  for (let i = 0; i < candidates.length; i += concurrency) {
    const batch = candidates.slice(i, i + concurrency);
    const settled = await Promise.allSettled(
      batch.map(async (file) => {
        const { data } = await octokit.rest.git.getBlob({
          owner,
          repo: name,
          file_sha: file.sha,
        });

        const raw =
          data.encoding === "base64"
            ? Buffer.from(data.content, "base64").toString("utf8")
            : data.content;

        // Skip binary-looking files containing null bytes or empty content
        if (!raw || !raw.trim() || raw.includes("\u0000")) {
          return null;
        }

        return {
          path: file.path,
          size: file.size,
          language: file.language,
          sha: file.sha,
          content: raw,
        } satisfies FetchedSourceFile;
      })
    );

    for (const item of settled) {
      if (item.status === "fulfilled" && item.value) {
        results.push(item.value);
      } else if (item.status === "rejected") {
        // Bubble up rate-limit errors immediately; skip individual unreadable files
        const mapped = mapGitHubError(item.reason);
        if (mapped.status === 429 || mapped.status === 401) {
          throw mapped;
        }
      }
    }
  }

  return results;
}
