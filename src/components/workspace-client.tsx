"use client";

import { useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeftRight,
  Code2,
  FolderTree,
  GitBranch,
  GitPullRequest,
  MessageSquareCode,
  ExternalLink,
} from "lucide-react";
import { CodebaseReader } from "@/components/codebase-reader";
import { PrReviewer } from "@/components/pr-reviewer";
import type { PublicRepo } from "@/lib/types";
import { cn } from "@/lib/utils";

type WorkspaceTab = "reader" | "pr";

const TABS: Array<{
  id: WorkspaceTab;
  label: string;
  icon: typeof MessageSquareCode;
}> = [
  { id: "reader", label: "Codebase Reader", icon: MessageSquareCode },
  { id: "pr", label: "PR Reviewer", icon: GitPullRequest },
];

export function WorkspaceClient({ repo }: { repo: PublicRepo }) {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("reader");
  const [mobileExplorerOpen, setMobileExplorerOpen] = useState(false);

  return (
    <div className="flex min-h-screen flex-col bg-[#09090b] lg:h-screen lg:overflow-hidden">
      {/* Shared Workspace Top Bar */}
      <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/90 bg-[#111114]/95 px-4 py-2.5 backdrop-blur-md">
        <div className="flex min-w-0 items-center gap-3">
          {activeTab === "reader" && (
            <button
              type="button"
              onClick={() => setMobileExplorerOpen(true)}
              aria-label="Open file explorer"
              className="inline-flex size-8 items-center justify-center rounded-md border border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800 lg:hidden"
            >
              <FolderTree className="size-4" />
            </button>
          )}

          <Link
            href="/"
            className="flex shrink-0 items-center gap-2 text-zinc-100 transition-opacity hover:opacity-90"
          >
            <span className="flex size-7 items-center justify-center rounded-md border border-emerald-500/35 bg-emerald-500/12 text-emerald-400">
              <Code2 className="size-4" />
            </span>
            <span className="hidden font-mono text-sm font-semibold tracking-tight sm:inline">
              CodeLens AI
            </span>
          </Link>

          <span className="hidden h-4 w-px bg-zinc-800 sm:block" />

          <div className="flex min-w-0 items-center gap-2">
            <a
              href={repo.url}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex min-w-0 items-center gap-1.5 font-mono text-xs font-semibold text-zinc-100 hover:text-emerald-300"
            >
              <span className="truncate">
                {repo.owner}/{repo.name}
              </span>
              <ExternalLink className="size-3 shrink-0 text-zinc-500" />
            </a>

            <span className="hidden items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 md:inline-flex">
              <GitBranch className="size-2.5" />
              {repo.defaultBranch}
            </span>

            <span className="hidden rounded border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300 sm:inline">
              {repo.indexedFileCount} files
            </span>
          </div>
        </div>

        {/* Segmented Framer Motion Tabs */}
        <div
          role="tablist"
          aria-label="Workspace mode"
          className="relative inline-flex items-center rounded-lg border border-zinc-800 bg-[#09090b] p-0.5"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "relative z-10 inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                  isActive
                    ? "text-zinc-950"
                    : "text-zinc-400 hover:text-zinc-100"
                )}
              >
                {isActive && (
                  <motion.span
                    layoutId="codelens-workspace-tab"
                    transition={{ type: "spring", stiffness: 450, damping: 34 }}
                    className="absolute inset-0 -z-10 rounded-md bg-gradient-to-r from-emerald-400 to-cyan-400 shadow-sm"
                  />
                )}
                <Icon className="size-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <Link
          href="/"
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900/90 px-2.5 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:bg-zinc-800 hover:text-zinc-100"
        >
          <ArrowLeftRight className="size-3.5" />
          <span className="hidden sm:inline">Switch Repo</span>
        </Link>
      </header>

      {/* Main 3-panel Workspace */}
      <main className="flex min-h-0 flex-1 flex-col">
        <AnimatePresence mode="wait" initial={false}>
          {activeTab === "reader" ? (
            <motion.div
              key="reader"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
              className="flex min-h-0 flex-1 flex-col"
            >
              <CodebaseReader
                repo={repo}
                mobileExplorerOpen={mobileExplorerOpen}
                onCloseMobileExplorer={() => setMobileExplorerOpen(false)}
              />
            </motion.div>
          ) : (
            <motion.div
              key="pr"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
              className="flex min-h-0 flex-1 flex-col"
            >
              <PrReviewer repo={repo} />
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}
