"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  GitBranch,
  GitPullRequest,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  FileText,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { PrDiffFlow } from "@/components/pr-diff-flow";
import type {
  PrReviewHeaderMeta,
  PullRequestSummary,
} from "@/lib/pr-review";
import { parsePrReviewSections } from "@/lib/pr-sections";
import type { PublicRepo } from "@/lib/types";
import { cn } from "@/lib/utils";

function decodeBase64Json<T>(encoded: string | null): T | null {
  if (!encoded) return null;
  try {
    const binary = atob(encoded);
    const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    return null;
  }
}

interface ReviewState {
  raw: string;
  meta: PrReviewHeaderMeta | null;
}

interface PrReviewerProps {
  repo: PublicRepo;
}

export function PrReviewer({ repo }: PrReviewerProps) {
  const [pulls, setPulls] = useState<PullRequestSummary[]>([]);
  const [loadingPulls, setLoadingPulls] = useState(true);
  const [pullsError, setPullsError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [selectedPrNumber, setSelectedPrNumber] = useState<number | null>(null);

  const [reviewsByPr, setReviewsByPr] = useState<Record<number, ReviewState>>(
    {}
  );
  const [reviewingPrNumber, setReviewingPrNumber] = useState<number | null>(
    null
  );

  const fetchPulls = useCallback(async () => {
    setLoadingPulls(true);
    setPullsError(null);
    try {
      const res = await fetch(
        `/api/pr-review?url=${encodeURIComponent(repo.url)}`
      );
      const data = (await res.json()) as {
        pulls?: PullRequestSummary[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || `Failed to load PRs (${res.status}).`);
      }
      const list = data.pulls ?? [];
      setPulls(list);
      setSelectedPrNumber((prev) =>
        prev && list.some((p) => p.number === prev)
          ? prev
          : list[0]?.number ?? null
      );
    } catch (error) {
      const msg =
        error instanceof Error
          ? error.message
          : "Could not load open Pull Requests.";
      setPullsError(msg);
      toast.error(msg);
    } finally {
      setLoadingPulls(false);
    }
  }, [repo.url]);

  useEffect(() => {
    void fetchPulls();
  }, [fetchPulls]);

  const filteredPulls = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return pulls;
    return pulls.filter(
      (pr) =>
        pr.title.toLowerCase().includes(q) ||
        pr.author.toLowerCase().includes(q) ||
        String(pr.number).includes(q)
    );
  }, [pulls, query]);

  const selectedPr = useMemo(
    () => pulls.find((p) => p.number === selectedPrNumber) ?? null,
    [pulls, selectedPrNumber]
  );

  const activeReview = selectedPr ? reviewsByPr[selectedPr.number] : undefined;
  const parsedSections = useMemo(
    () => parsePrReviewSections(activeReview?.raw ?? ""),
    [activeReview?.raw]
  );
  const isReviewingSelected =
    selectedPr !== null && reviewingPrNumber === selectedPr.number;

  const handleReviewPr = async (prNumber: number) => {
    if (reviewingPrNumber !== null) return;
    setReviewingPrNumber(prNumber);
    setReviewsByPr((prev) => ({
      ...prev,
      [prNumber]: { raw: "", meta: null },
    }));

    try {
      const res = await fetch("/api/pr-review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: repo.url, prNumber }),
      });

      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(
          errData.error || `Failed to review PR #${prNumber} (${res.status}).`
        );
      }

      const meta = decodeBase64Json<PrReviewHeaderMeta>(
        res.headers.get("X-CodeLens-PR")
      );
      if (meta) {
        setReviewsByPr((prev) => ({
          ...prev,
          [prNumber]: { raw: prev[prNumber]?.raw ?? "", meta },
        }));
      }

      const reader = res.body?.getReader();
      if (!reader) {
        throw new Error("Streaming review body was unavailable.");
      }

      const decoder = new TextDecoder();
      let accumulated = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        accumulated += decoder.decode(value, { stream: true });
        const snapshot = accumulated;
        setReviewsByPr((prev) => ({
          ...prev,
          [prNumber]: {
            raw: snapshot,
            meta: prev[prNumber]?.meta ?? meta,
          },
        }));
      }

      accumulated += decoder.decode();
      setReviewsByPr((prev) => ({
        ...prev,
        [prNumber]: {
          raw: accumulated,
          meta: prev[prNumber]?.meta ?? meta,
        },
      }));
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : "Failed to review PR.";
      toast.error(msg);
      setReviewsByPr((prev) => {
        const next = { ...prev };
        if (!next[prNumber]?.raw) delete next[prNumber];
        return next;
      });
    } finally {
      setReviewingPrNumber(null);
    }
  };

  const cards = [
    {
      key: "summary",
      title: "Summary",
      icon: FileText,
      content: parsedSections.summary,
      border: "border-sky-500/30",
      bg: "bg-sky-500/[0.04]",
      iconColor: "text-sky-400",
      headerText: "text-sky-200",
    },
    {
      key: "bugs",
      title: "Potential Bugs",
      icon: AlertTriangle,
      content: parsedSections.bugs,
      border: "border-amber-500/35",
      bg: "bg-amber-500/[0.04]",
      iconColor: "text-amber-400",
      headerText: "text-amber-200",
    },
    {
      key: "security",
      title: "Security & Performance",
      icon: ShieldAlert,
      content: parsedSections.securityPerformance,
      border: "border-red-500/35",
      bg: "bg-red-500/[0.04]",
      iconColor: "text-red-400",
      headerText: "text-red-200",
    },
    {
      key: "suggestions",
      title: "Actionable Suggestions",
      icon: CheckCircle2,
      content: parsedSections.suggestions,
      border: "border-emerald-500/35",
      bg: "bg-emerald-500/[0.04]",
      iconColor: "text-emerald-400",
      headerText: "text-emerald-200",
    },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[290px_minmax(320px,1.05fr)_minmax(360px,1.1fr)]">
      {/* Left Panel: Open Pull Requests */}
      <aside className="flex max-h-[300px] flex-col border-b border-zinc-800/90 bg-[#111114] lg:max-h-none lg:min-h-0 lg:border-r lg:border-b-0">
        <div className="flex items-center justify-between border-b border-zinc-800/90 px-3 py-2.5">
          <div className="flex items-center gap-2">
            <GitPullRequest className="size-3.5 text-emerald-400" />
            <span className="text-xs font-semibold tracking-wide text-zinc-200 uppercase">
              Open Pull Requests
            </span>
            <span className="rounded bg-zinc-800/90 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
              {pulls.length}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void fetchPulls()}
            disabled={loadingPulls}
            aria-label="Refresh pull requests"
            className="rounded p-1 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-40"
          >
            <RefreshCw
              className={cn("size-3.5", loadingPulls && "animate-spin")}
            />
          </button>
        </div>

        <div className="border-b border-zinc-800/80 p-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search PR #, title, or author..."
              className="h-8 w-full rounded-md border border-zinc-800 bg-[#09090b] pr-7 pl-8 font-mono text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-emerald-500/50 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="absolute top-1/2 right-2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
                aria-label="Clear search"
              >
                <X className="size-3" />
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2">
          {loadingPulls ? (
            <div className="flex items-center justify-center gap-2 py-10 text-xs text-zinc-500">
              <Loader2 className="size-3.5 animate-spin text-emerald-400" />
              Fetching open PRs...
            </div>
          ) : pullsError ? (
            <div className="space-y-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
              <p>{pullsError}</p>
              <button
                type="button"
                onClick={() => void fetchPulls()}
                className="rounded border border-red-500/40 bg-red-500/20 px-2.5 py-1 text-[11px] font-medium hover:bg-red-500/30"
              >
                Retry
              </button>
            </div>
          ) : filteredPulls.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
              <GitPullRequest className="mb-2 size-6 text-zinc-700" />
              <p className="text-xs font-medium text-zinc-300">
                {pulls.length === 0
                  ? "No open Pull Requests"
                  : "No matching Pull Requests"}
              </p>
              <p className="mt-1 text-[11px] text-zinc-500">
                {pulls.length === 0
                  ? `${repo.owner}/${repo.name} currently has zero open PRs.`
                  : "Try a different search filter."}
              </p>
            </div>
          ) : (
            <div className="space-y-1.5">
              {filteredPulls.map((pr) => {
                const isSelected = pr.number === selectedPrNumber;
                const hasReviewed = Boolean(reviewsByPr[pr.number]?.raw);
                return (
                  <button
                    key={pr.number}
                    type="button"
                    onClick={() => setSelectedPrNumber(pr.number)}
                    className={cn(
                      "w-full rounded-lg border p-2.5 text-left transition-colors",
                      isSelected
                        ? "border-emerald-500/45 bg-emerald-500/10"
                        : "border-zinc-800/80 bg-[#0d0d10]/80 hover:border-zinc-700 hover:bg-zinc-900"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold text-emerald-400">
                        #{pr.number}
                      </span>
                      <div className="flex items-center gap-1">
                        {pr.draft && (
                          <span className="rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 font-mono text-[9px] text-zinc-400 uppercase">
                            Draft
                          </span>
                        )}
                        {hasReviewed && (
                          <span className="rounded border border-emerald-500/35 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9px] text-emerald-300 uppercase">
                            Reviewed
                          </span>
                        )}
                      </div>
                    </div>
                    <p className="mt-1 line-clamp-2 text-[12.5px] font-medium text-zinc-100">
                      {pr.title}
                    </p>
                    <div className="mt-1.5 flex items-center gap-2 font-mono text-[10.5px] text-zinc-500">
                      <span className="truncate">@{pr.author}</span>
                      <span>·</span>
                      <span className="inline-flex min-w-0 items-center gap-0.5 truncate">
                        <GitBranch className="size-2.5 shrink-0" />
                        <span className="truncate">{pr.headRef}</span>
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      {/* Center Panel: Visual Diff Flow */}
      <section className="min-h-[380px] border-b border-zinc-800/90 lg:min-h-0 lg:border-r lg:border-b-0">
        <PrDiffFlow
          prNumber={selectedPr?.number ?? null}
          prTitle={selectedPr?.title ?? ""}
          headRef={selectedPr?.headRef ?? ""}
          baseRef={selectedPr?.baseRef ?? ""}
          reviewedFiles={activeReview?.meta?.reviewedFiles ?? []}
          skippedFileCount={activeReview?.meta?.skippedFileCount ?? 0}
          sections={parsedSections}
          isReviewing={isReviewingSelected}
          hasReview={Boolean(activeReview?.raw.trim())}
        />
      </section>

      {/* Right Panel: Structured AI Review */}
      <section className="flex min-h-[460px] flex-col bg-[#0d0d10] lg:min-h-0">
        {selectedPr ? (
          <>
            <div className="space-y-3 border-b border-zinc-800/90 bg-[#111114] px-4 py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 font-mono text-[11px] text-zinc-400">
                    <span className="font-semibold text-emerald-400">
                      PR #{selectedPr.number}
                    </span>
                    <span>@{selectedPr.author}</span>
                  </div>
                  <h2 className="mt-0.5 text-sm font-semibold text-zinc-100">
                    {selectedPr.title}
                  </h2>
                  <p className="mt-1 font-mono text-[11px] text-zinc-500">
                    {selectedPr.headRef} → {selectedPr.baseRef}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleReviewPr(selectedPr.number)}
                  disabled={reviewingPrNumber !== null}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-emerald-500 px-3 text-xs font-semibold text-emerald-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isReviewingSelected ? (
                    <>
                      <Loader2 className="size-3.5 animate-spin" />
                      Reviewing diff...
                    </>
                  ) : (
                    <>
                      <Sparkles className="size-3.5" />
                      {activeReview?.raw ? "Re-run Review" : "Review PR"}
                    </>
                  )}
                </button>

                <a
                  href={selectedPr.htmlUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-zinc-700/90 bg-zinc-900 px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:bg-zinc-800"
                >
                  View on GitHub
                  <ExternalLink className="size-3" />
                </a>

                {activeReview?.meta && (
                  <span className="ml-auto font-mono text-[10.5px] text-zinc-500">
                    {activeReview.meta.reviewedFileCount} reviewed
                    {activeReview.meta.skippedFileCount > 0
                      ? ` · ${activeReview.meta.skippedFileCount} skipped`
                      : ""}
                    {activeReview.meta.truncated ? " · truncated" : ""}
                  </span>
                )}
              </div>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {!activeReview && !isReviewingSelected ? (
                <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800 bg-[#111114]/60 px-6 py-14 text-center">
                  <Sparkles className="mb-2.5 size-6 text-emerald-400/80" />
                  <p className="text-sm font-medium text-zinc-200">
                    Ready to review PR #{selectedPr.number}
                  </p>
                  <p className="mt-1 max-w-sm text-xs leading-relaxed text-zinc-500">
                    Click <strong className="text-zinc-300">Review PR</strong>{" "}
                    to fetch the filtered git diff and stream a structured AI
                    review across Summary, Potential Bugs, Security &amp;
                    Performance, and Actionable Suggestions.
                  </p>
                </div>
              ) : (
                cards.map((card) => {
                  const Icon = card.icon;
                  return (
                    <div
                      key={card.key}
                      className={cn(
                        "rounded-xl border p-3.5",
                        card.border,
                        card.bg
                      )}
                    >
                      <div className="mb-2 flex items-center gap-2">
                        <Icon className={cn("size-4", card.iconColor)} />
                        <h3
                          className={cn(
                            "text-xs font-semibold tracking-wide uppercase",
                            card.headerText
                          )}
                        >
                          {card.title}
                        </h3>
                        {isReviewingSelected && !card.content && (
                          <Loader2 className="ml-auto size-3 animate-spin text-zinc-500" />
                        )}
                      </div>

                      {card.content ? (
                        <MarkdownRenderer content={card.content} />
                      ) : (
                        <p className="font-mono text-xs text-zinc-500">
                          {isReviewingSelected
                            ? "Waiting for stream..."
                            : "No notes generated for this section."}
                        </p>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </>
        ) : (
          <div className="flex h-full flex-col items-center justify-center px-6 py-16 text-center text-zinc-500">
            <GitPullRequest className="mb-2 size-7 text-zinc-700" />
            <p className="text-sm font-medium text-zinc-300">
              No Pull Request selected
            </p>
            <p className="mt-1 max-w-xs text-xs text-zinc-500">
              {pulls.length === 0
                ? "This repository has no open Pull Requests to review right now."
                : "Choose an open PR on the left to inspect its diff and run an automated review."}
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
