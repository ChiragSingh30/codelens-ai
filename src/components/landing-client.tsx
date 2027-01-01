"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  ArrowRight,
  Check,
  Code2,
  FolderGit2,
  GitPullRequest,
  Loader2,
  MessageSquareCode,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import type { IngestProgressEvent, IngestStage, PublicRepo } from "@/lib/types";
import { cn } from "@/lib/utils";

const SAMPLE_REPOS = [
  { label: "vercel/next-learn", url: "https://github.com/vercel/next-learn" },
  { label: "shadcn-ui/ui", url: "https://github.com/shadcn-ui/ui" },
  {
    label: "drizzle-team/drizzle-orm",
    url: "https://github.com/drizzle-team/drizzle-orm",
  },
];

const PIPELINE_STEPS = [
  { id: 1, label: "1 // Fetch Git Tree" },
  { id: 2, label: "2 // Filter Source Files" },
  { id: 3, label: "3 // Generate Embeddings" },
  { id: 4, label: "4 // Map Visual Code Nodes" },
  { id: 5, label: "5 // Ready for Chat & Review" },
];

function mapStageToStep(stage: IngestStage): number {
  switch (stage) {
    case "checking_cache":
    case "fetching_tree":
      return 1;
    case "filtering_files":
    case "fetching_contents":
    case "chunking":
      return 2;
    case "generating_embeddings":
      return 3;
    case "generating_overview":
    case "saving":
      return 4;
    case "ready":
      return 5;
    case "error":
      return 0;
  }
}

interface LandingClientProps {
  recentRepos: Array<
    Pick<PublicRepo, "id" | "owner" | "name" | "indexedFileCount" | "language">
  >;
}

export function LandingClient({ recentRepos }: LandingClientProps) {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [activeStep, setActiveStep] = useState(0);
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const analyzeRepo = async (targetUrl: string) => {
    const trimmed = targetUrl.trim();
    if (!trimmed) {
      setErrorMessage("Please paste a public GitHub repository URL.");
      return;
    }

    setUrl(trimmed);
    setErrorMessage(null);
    setIsAnalyzing(true);
    setActiveStep(1);
    setStatusMessage("Connecting to CodeLens ingestion pipeline...");

    try {
      const res = await fetch("/api/ingest", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/x-ndjson",
        },
        body: JSON.stringify({ url: trimmed, stream: true }),
      });

      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || `Request failed (${res.status}).`);
      }

      const reader = res.body?.getReader();
      if (!reader) {
        throw new Error("Streaming progress body was unavailable.");
      }

      const decoder = new TextDecoder();
      let buffer = "";
      let resolvedRepo: PublicRepo | null = null;
      let wasCached = false;

      const processLine = (line: string) => {
        const clean = line.trim();
        if (!clean) return;
        const event = JSON.parse(clean) as IngestProgressEvent;

        if (event.stage === "error") {
          throw new Error(event.error || event.message || "Ingestion failed.");
        }

        const step = mapStageToStep(event.stage);
        setActiveStep((prev) => Math.max(prev, step));
        setStatusMessage(event.message);

        if (event.stage === "ready" && event.repo) {
          resolvedRepo = event.repo;
          wasCached = Boolean(event.cached);
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          processLine(line);
        }
      }

      buffer += decoder.decode();
      if (buffer.trim()) {
        processLine(buffer);
      }

      if (!resolvedRepo) {
        throw new Error("Ingestion finished without returning repository data.");
      }

      const targetRepo = resolvedRepo as PublicRepo;
      setActiveStep(5);
      toast.success(
        wasCached
          ? `Loaded ${targetRepo.owner}/${targetRepo.name} from cache.`
          : `Indexed ${targetRepo.indexedFileCount} files for ${targetRepo.owner}/${targetRepo.name}!`
      );

      window.setTimeout(() => {
        router.push(`/workspace/${targetRepo.id}`);
      }, 280);
    } catch (error) {
      const msg =
        error instanceof Error
          ? error.message
          : "Could not analyze repository. Please try again.";
      setErrorMessage(msg);
      setIsAnalyzing(false);
      toast.error(msg);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void analyzeRepo(url);
  };

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-[#09090b]">
      {/* Subtle architectural dot grid & emerald/cyan glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(#27272a_1px,transparent_1px)] [background-size:24px_24px] opacity-40"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 left-1/2 h-[380px] w-[760px] -translate-x-1/2 rounded-full bg-emerald-500/10 blur-[120px]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute right-0 bottom-0 h-[280px] w-[420px] rounded-full bg-cyan-500/8 blur-[120px]"
      />

      {/* Minimal Top Bar */}
      <header className="relative z-10 border-b border-zinc-800/70 bg-[#09090b]/80 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex size-7 items-center justify-center rounded-md border border-emerald-500/35 bg-emerald-500/12 text-emerald-400">
              <Code2 className="size-4" />
            </span>
            <span className="font-mono text-sm font-semibold tracking-tight text-zinc-100">
              CodeLens AI
            </span>
          </div>

          <a
            href="https://github.com"
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-[#111114] px-3 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:text-zinc-100"
          >
            <FolderGit2 className="size-3.5" />
            GitHub
          </a>
        </div>
      </header>

      {/* Focused Hero */}
      <main className="relative z-10 mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center px-6 py-16 text-center">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24 }}
          className="mb-5 inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 font-mono text-[11px] text-emerald-300"
        >
          <Sparkles className="size-3" />
          RAG Codebase Reader · Automated PR Reviewer
        </motion.div>

        <motion.h1
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.26, delay: 0.04 }}
          className="max-w-3xl text-4xl font-semibold tracking-tight text-zinc-50 sm:text-5xl lg:text-[54px] lg:leading-[1.08]"
        >
          Understand any codebase in seconds with interactive node flows
        </motion.h1>

        <motion.p
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.26, delay: 0.08 }}
          className="mt-4 max-w-2xl text-[15px] leading-relaxed text-zinc-400 sm:text-base"
        >
          Paste any public GitHub repository URL to map its architecture graph,
          chat with embedded source files using exact citations, and stream
          structured Pull Request reviews.
        </motion.p>

        {/* Repo URL Input Bar */}
        <motion.form
          onSubmit={handleSubmit}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.26, delay: 0.12 }}
          className="mt-8 flex w-full max-w-2xl flex-col gap-2.5 sm:flex-row"
        >
          <input
            type="text"
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              if (errorMessage) setErrorMessage(null);
            }}
            disabled={isAnalyzing}
            aria-label="Public GitHub repository URL"
            placeholder="https://github.com/owner/repo"
            className="h-12 flex-1 rounded-lg border border-zinc-800 bg-[#111114] px-4 font-mono text-sm text-zinc-100 shadow-inner placeholder:text-zinc-500 focus:border-emerald-500/60 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={isAnalyzing}
            className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-emerald-500 to-cyan-500 px-6 text-sm font-semibold text-zinc-950 shadow-lg shadow-emerald-500/15 transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isAnalyzing ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Analyzing...
              </>
            ) : (
              <>
                Analyze Repo
                <ArrowRight className="size-4" />
              </>
            )}
          </button>
        </motion.form>

        {/* Sample Repo Chips */}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <span className="font-mono text-[11px] text-zinc-500">Try:</span>
          {SAMPLE_REPOS.map((sample) => (
            <button
              key={sample.url}
              type="button"
              disabled={isAnalyzing}
              onClick={() => void analyzeRepo(sample.url)}
              className="rounded-md border border-zinc-800 bg-[#111114]/90 px-2.5 py-1 font-mono text-[11.5px] text-zinc-300 transition-colors hover:border-emerald-500/45 hover:text-emerald-300 disabled:opacity-50"
            >
              {sample.label}
            </button>
          ))}
        </div>

        {/* Inline Error State with Retry */}
        <AnimatePresence>
          {errorMessage && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
              className="mt-5 flex w-full max-w-2xl flex-wrap items-center justify-between gap-3 rounded-lg border border-red-500/35 bg-red-500/10 px-4 py-3 text-left"
            >
              <div className="flex min-w-0 flex-1 items-start gap-2.5 text-xs text-red-200">
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-red-400" />
                <span className="leading-relaxed">{errorMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => void analyzeRepo(url)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-red-500/40 bg-red-500/20 px-3 py-1.5 text-xs font-medium text-red-100 transition-colors hover:bg-red-500/30"
              >
                <RotateCcw className="size-3.5" />
                Retry
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Interactive 5-Step Horizontal Node Pipeline */}
        <div className="mt-12 w-full max-w-5xl">
          <div className="rounded-xl border border-zinc-800/90 bg-[#111114]/90 p-4 shadow-xl shadow-black/40">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-5">
              {PIPELINE_STEPS.map((step, idx) => {
                const isDone = activeStep > step.id || activeStep === 5;
                const isCurrent = isAnalyzing && activeStep === step.id;
                return (
                  <div
                    key={step.id}
                    className={cn(
                      "relative flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-all duration-200",
                      isDone
                        ? "border-emerald-500/45 bg-emerald-500/10 text-emerald-200"
                        : isCurrent
                          ? "border-cyan-500/55 bg-cyan-500/10 text-cyan-100 ring-1 ring-cyan-500/30"
                          : "border-zinc-800/90 bg-[#09090b]/80 text-zinc-500"
                    )}
                  >
                    <div
                      className={cn(
                        "flex size-5 shrink-0 items-center justify-center rounded-full border",
                        isDone
                          ? "border-emerald-400 bg-emerald-500 text-zinc-950"
                          : isCurrent
                            ? "border-cyan-400 bg-cyan-500/20 text-cyan-300"
                            : "border-zinc-700 bg-zinc-900 text-zinc-500"
                      )}
                    >
                      <AnimatePresence mode="wait" initial={false}>
                        {isDone ? (
                          <motion.span
                            key="done"
                            initial={{ scale: 0.6, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            exit={{ scale: 0.6, opacity: 0 }}
                            transition={{ duration: 0.15 }}
                          >
                            <Check className="size-3 stroke-[3]" />
                          </motion.span>
                        ) : isCurrent ? (
                          <motion.span
                            key="spin"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                          >
                            <Loader2 className="size-3 animate-spin" />
                          </motion.span>
                        ) : (
                          <span className="font-mono text-[9px] font-semibold">
                            {idx + 1}
                          </span>
                        )}
                      </AnimatePresence>
                    </div>
                    <span className="font-mono text-[10.5px] leading-tight font-medium">
                      {step.label}
                    </span>
                  </div>
                );
              })}
            </div>

            {statusMessage && (
              <p className="mt-3 font-mono text-[11px] text-zinc-400">
                {statusMessage}
              </p>
            )}
          </div>
        </div>

        {/* Recently Indexed Repos (quick resume from Supabase cache) */}
        {recentRepos.length > 0 && (
          <div className="mt-8 w-full max-w-5xl text-left">
            <p className="mb-2.5 font-mono text-[11px] text-zinc-500 uppercase">
              Cached Workspaces
            </p>
            <div className="grid gap-2.5 sm:grid-cols-3">
              {recentRepos.map((repo) => (
                <Link
                  key={repo.id}
                  href={`/workspace/${repo.id}`}
                  className="group flex items-center justify-between rounded-lg border border-zinc-800/90 bg-[#111114]/80 px-3.5 py-2.5 transition-colors hover:border-emerald-500/40 hover:bg-zinc-900"
                >
                  <div className="min-w-0">
                    <p className="truncate font-mono text-xs font-semibold text-zinc-100 group-hover:text-emerald-300">
                      {repo.owner}/{repo.name}
                    </p>
                    <p className="mt-0.5 font-mono text-[10.5px] text-zinc-500">
                      {repo.indexedFileCount} files
                      {repo.language ? ` · ${repo.language}` : ""}
                    </p>
                  </div>
                  <ArrowRight className="size-3.5 shrink-0 text-zinc-600 transition-transform group-hover:translate-x-0.5 group-hover:text-emerald-400" />
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Feature Trio */}
        <div className="mt-10 grid w-full max-w-5xl gap-3 text-left sm:grid-cols-3">
          <div className="rounded-xl border border-zinc-800/80 bg-[#111114]/70 p-4">
            <Code2 className="mb-2 size-4 text-cyan-400" />
            <h2 className="text-sm font-semibold text-zinc-100">
              Visual Node Flows
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-zinc-400">
              Explore layered architecture and real import edges on an
              interactive dotted-grid canvas.
            </p>
          </div>
          <div className="rounded-xl border border-zinc-800/80 bg-[#111114]/70 p-4">
            <MessageSquareCode className="mb-2 size-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-zinc-100">
              Cited RAG Chat
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-zinc-400">
              Stream answers grounded in pgvector embeddings with clickable file
              badges synced to the graph.
            </p>
          </div>
          <div className="rounded-xl border border-zinc-800/80 bg-[#111114]/70 p-4">
            <GitPullRequest className="mb-2 size-4 text-violet-400" />
            <h2 className="text-sm font-semibold text-zinc-100">
              Automated PR Reviewer
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-zinc-400">
              Visualize changed files and stream bugs, security checks, and
              copyable fix suggestions.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
