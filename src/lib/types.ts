import type { IndexedFileEntry, Repo } from "@/db/schema";

export type IngestStage =
  | "checking_cache"
  | "fetching_tree"
  | "filtering_files"
  | "fetching_contents"
  | "chunking"
  | "generating_embeddings"
  | "generating_overview"
  | "saving"
  | "ready"
  | "error";

export interface PublicRepo {
  id: string;
  url: string;
  owner: string;
  name: string;
  defaultBranch: string;
  description: string | null;
  language: string | null;
  stars: number;
  commitSha: string | null;
  status: Repo["status"];
  errorMessage: string | null;
  summary: string | null;
  techStack: string[];
  entryPoints: string[];
  indexedFiles: IndexedFileEntry[];
  indexedFileCount: number;
  chunkCount: number;
  indexedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IngestProgressEvent {
  stage: IngestStage;
  message: string;
  progress: number;
  cached?: boolean;
  repo?: PublicRepo;
  error?: string;
  status?: number;
}

export function serializeRepo(repo: Repo): PublicRepo {
  return {
    id: repo.id,
    url: repo.url,
    owner: repo.owner,
    name: repo.name,
    defaultBranch: repo.defaultBranch,
    description: repo.description,
    language: repo.language,
    stars: repo.stars,
    commitSha: repo.commitSha,
    status: repo.status,
    errorMessage: repo.errorMessage,
    summary: repo.summary,
    techStack: repo.techStack ?? [],
    entryPoints: repo.entryPoints ?? [],
    indexedFiles: repo.indexedFiles ?? [],
    indexedFileCount: repo.indexedFileCount,
    chunkCount: repo.chunkCount,
    indexedAt: repo.indexedAt ? repo.indexedAt.toISOString() : null,
    createdAt: repo.createdAt.toISOString(),
    updatedAt: repo.updatedAt.toISOString(),
  };
}
