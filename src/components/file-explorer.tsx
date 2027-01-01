"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  Folder,
  FolderOpen,
  Search,
  X,
} from "lucide-react";
import type { IndexedFileEntry } from "@/db/schema";
import { cn } from "@/lib/utils";

interface TreeNode {
  name: string;
  path: string;
  isFolder: boolean;
  file?: IndexedFileEntry;
  children: TreeNode[];
}

function buildFileTree(files: IndexedFileEntry[]): TreeNode[] {
  const root: TreeNode = {
    name: "",
    path: "",
    isFolder: true,
    children: [],
  };

  for (const file of files) {
    const parts = file.path.split("/");
    let current = root;
    let runningPath = "";

    parts.forEach((part, idx) => {
      runningPath = runningPath ? `${runningPath}/${part}` : part;
      const isFile = idx === parts.length - 1;
      let next = current.children.find(
        (c) => c.name === part && c.isFolder === !isFile
      );
      if (!next) {
        next = {
          name: part,
          path: runningPath,
          isFolder: !isFile,
          ...(isFile ? { file } : {}),
          children: [],
        };
        current.children.push(next);
      }
      current = next;
    });
  }

  const sortNodes = (nodes: TreeNode[]) => {
    nodes.sort((a, b) => {
      if (a.isFolder !== b.isFolder) return a.isFolder ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const node of nodes) {
      if (node.isFolder) sortNodes(node.children);
    }
  };

  sortNodes(root.children);
  return root.children;
}

const LANGUAGE_DOT_COLORS: Record<string, string> = {
  typescript: "bg-blue-400",
  tsx: "bg-cyan-400",
  javascript: "bg-amber-400",
  jsx: "bg-amber-300",
  python: "bg-emerald-400",
  go: "bg-sky-400",
  rust: "bg-orange-400",
  sql: "bg-violet-400",
  markdown: "bg-zinc-400",
  json: "bg-yellow-500",
  css: "bg-pink-400",
};

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  return `${(bytes / 1024).toFixed(1)}KB`;
}

interface FileExplorerProps {
  files: IndexedFileEntry[];
  activeFile: string | null;
  citedFiles: Set<string>;
  pulsingFile: string | null;
  onSelectFile: (filePath: string) => void;
  onCloseMobile?: () => void;
}

export function FileExplorer({
  files,
  activeFile,
  citedFiles,
  pulsingFile,
  onSelectFile,
  onCloseMobile,
}: FileExplorerProps) {
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());

  const filteredFiles = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return files;
    return files.filter((f) => f.path.toLowerCase().includes(q));
  }, [files, query]);

  const tree = useMemo(() => buildFileTree(filteredFiles), [filteredFiles]);

  const toggleFolder = (path: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const renderNode = (node: TreeNode, depth: number) => {
    if (node.isFolder) {
      const isExpanded = query.trim().length > 0 || !collapsed.has(node.path);
      return (
        <div key={node.path}>
          <button
            type="button"
            onClick={() => toggleFolder(node.path)}
            style={{ paddingLeft: `${depth * 12 + 8}px` }}
            className="flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left text-[12.5px] text-zinc-300 transition-colors hover:bg-zinc-800/60 hover:text-zinc-100"
          >
            {isExpanded ? (
              <ChevronDown className="size-3.5 shrink-0 text-zinc-500" />
            ) : (
              <ChevronRight className="size-3.5 shrink-0 text-zinc-500" />
            )}
            {isExpanded ? (
              <FolderOpen className="size-3.5 shrink-0 text-zinc-400" />
            ) : (
              <Folder className="size-3.5 shrink-0 text-zinc-500" />
            )}
            <span className="truncate font-mono text-[12px]">{node.name}</span>
          </button>

          <AnimatePresence initial={false}>
            {isExpanded && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.14 }}
                className="overflow-hidden"
              >
                {node.children.map((child) => renderNode(child, depth + 1))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      );
    }

    const isActive = node.path === activeFile;
    const isCited = citedFiles.has(node.path);
    const isPulsing = node.path === pulsingFile;
    const lang = node.file?.language ?? "text";
    const dotClass = LANGUAGE_DOT_COLORS[lang] ?? "bg-zinc-500";

    return (
      <button
        key={node.path}
        type="button"
        onClick={() => {
          onSelectFile(node.path);
          onCloseMobile?.();
        }}
        style={{ paddingLeft: `${depth * 12 + 22}px` }}
        title={`${node.path}${node.file ? ` (${formatFileSize(node.file.size)})` : ""}`}
        className={cn(
          "group flex w-full items-center justify-between gap-2 rounded-md py-1 pr-2 text-left transition-colors",
          isActive
            ? "bg-emerald-500/12 text-emerald-200 ring-1 ring-emerald-500/35"
            : isCited
              ? "bg-violet-500/10 text-violet-200 hover:bg-violet-500/15"
              : "text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-100",
          isPulsing && "codelens-pulse"
        )}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <span className={cn("size-1.5 shrink-0 rounded-full", dotClass)} />
          <span className="truncate font-mono text-[12px]">{node.name}</span>
        </span>

        {isActive || isCited ? (
          <span
            className={cn(
              "shrink-0 rounded px-1 py-0.5 font-mono text-[9px] font-semibold tracking-wider uppercase",
              isActive
                ? "bg-emerald-500/20 text-emerald-300"
                : "bg-violet-500/20 text-violet-300"
            )}
          >
            NODE_ACTIVE
          </span>
        ) : node.file ? (
          <span className="hidden shrink-0 font-mono text-[10px] text-zinc-600 group-hover:inline">
            {formatFileSize(node.file.size)}
          </span>
        ) : null}
      </button>
    );
  };

  return (
    <aside className="flex h-full flex-col bg-[#111114]">
      <div className="flex items-center justify-between border-b border-zinc-800/90 px-3 py-2.5">
        <div className="flex items-center gap-2">
          <FileCode2 className="size-3.5 text-emerald-400" />
          <span className="text-xs font-semibold tracking-wide text-zinc-200 uppercase">
            File Explorer
          </span>
          <span className="rounded bg-zinc-800/90 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
            {files.length}
          </span>
        </div>
        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 lg:hidden"
            aria-label="Close file explorer"
          >
            <X className="size-4" />
          </button>
        )}
      </div>

      <div className="border-b border-zinc-800/80 p-2">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter indexed files..."
            className="h-8 w-full rounded-md border border-zinc-800 bg-[#09090b] pr-7 pl-8 font-mono text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-emerald-500/50 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute top-1/2 right-2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
              aria-label="Clear filter"
            >
              <X className="size-3" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-1.5 py-2">
        {tree.length > 0 ? (
          <div className="space-y-0.5">{tree.map((n) => renderNode(n, 0))}</div>
        ) : (
          <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
            <p className="text-xs text-zinc-500">
              No files match &ldquo;{query}&rdquo;.
            </p>
          </div>
        )}
      </div>
    </aside>
  );
}
