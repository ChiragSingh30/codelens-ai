"use client";

import "@xyflow/react/dist/style.css";

import { useMemo } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  Position,
  ReactFlow,
  type NodeProps,
  type NodeTypes,
} from "@xyflow/react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Database,
  FileCode2,
  GitBranch,
  Layers,
  MessageSquareCode,
  Sparkles,
  X,
} from "lucide-react";
import type { IndexedFileEntry } from "@/db/schema";
import type { DetectedImportEdge } from "@/app/api/repos/[id]/graph/route";
import {
  buildArchitectureGraph,
  LAYER_META,
  type ArchFlowNode,
  type ArchitectureLayer,
} from "@/lib/architecture-graph";
import { cn } from "@/lib/utils";

function ArchFileNode({ data }: NodeProps<ArchFlowNode>) {
  const meta = LAYER_META[data.layer];

  return (
    <div
      className={cn(
        "group relative w-[210px] rounded-lg border bg-[#111114]/95 px-3 py-2.5 shadow-lg shadow-black/40 transition-all duration-150",
        data.isActive
          ? "border-emerald-400/80 ring-2 ring-emerald-500/35"
          : data.isCited
            ? "border-violet-400/70 ring-1 ring-violet-500/30"
            : "border-zinc-800 hover:border-zinc-600",
        data.isPulsing && "codelens-pulse"
      )}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!size-2 !border-zinc-700 !bg-zinc-600"
      />
      <Handle
        type="source"
        position={Position.Right}
        className="!size-2 !border-zinc-700 !bg-zinc-600"
      />

      <div className="mb-1 flex items-center justify-between gap-2">
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[9px] font-medium tracking-wider uppercase",
            meta.badgeClass
          )}
        >
          {data.layer === "data" ? (
            <Database className="size-2.5" />
          ) : data.isEntryPoint ? (
            <Sparkles className="size-2.5" />
          ) : (
            <FileCode2 className="size-2.5" />
          )}
          {meta.title}
        </span>

        {data.isActive ? (
          <span className="size-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
        ) : data.isCited ? (
          <span className="size-2 rounded-full bg-violet-400 shadow-[0_0_8px_#a78bfa]" />
        ) : null}
      </div>

      <p className="truncate font-mono text-[12px] font-semibold text-zinc-100">
        {data.label}
      </p>
      <p className="mt-0.5 truncate font-mono text-[10px] text-zinc-500">
        {data.folder}
      </p>
    </div>
  );
}

const NODE_TYPES: NodeTypes = {
  archFile: ArchFileNode,
};

interface ArchitectureFlowProps {
  files: IndexedFileEntry[];
  entryPoints: string[];
  importEdges: DetectedImportEdge[];
  activeFile: string | null;
  citedFiles: Set<string>;
  pulsingFile: string | null;
  onSelectFile: (filePath: string) => void;
  onClearActiveFile: () => void;
  onAskAboutFile: (filePath: string) => void;
}

export function ArchitectureFlow({
  files,
  entryPoints,
  importEdges,
  activeFile,
  citedFiles,
  pulsingFile,
  onSelectFile,
  onClearActiveFile,
  onAskAboutFile,
}: ArchitectureFlowProps) {
  const { nodes, edges, layerCounts } = useMemo(
    () =>
      buildArchitectureGraph({
        files,
        entryPoints,
        importEdges,
        activeFile,
        citedFiles,
        pulsingFile,
      }),
    [files, entryPoints, importEdges, activeFile, citedFiles, pulsingFile]
  );

  const activeLayerEntries = (
    Object.keys(LAYER_META) as ArchitectureLayer[]
  ).filter((layer) => layerCounts[layer] > 0);

  return (
    <div className="relative flex h-full min-h-[420px] w-full flex-col bg-[#09090b]">
      {/* Subtle canvas header & layer legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/90 bg-[#0d0d10]/90 px-3.5 py-2">
        <div className="flex items-center gap-2">
          <Layers className="size-3.5 text-cyan-400" />
          <span className="text-xs font-semibold tracking-wide text-zinc-200 uppercase">
            Architecture Flow
          </span>
          <span className="hidden rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 sm:inline">
            {nodes.length} nodes · {edges.length} links
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {activeLayerEntries.map((layer) => (
            <span
              key={layer}
              className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900/80 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400"
            >
              <span
                className="size-1.5 rounded-full"
                style={{ backgroundColor: LAYER_META[layer].accent }}
              />
              {LAYER_META[layer].title}
            </span>
          ))}
        </div>
      </div>

      {/* Explicit-height React Flow canvas */}
      <div className="relative h-[460px] min-h-[380px] w-full flex-1">
        {nodes.length > 0 ? (
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            onNodeClick={(_evt, node) => onSelectFile(node.id)}
            fitView
            fitViewOptions={{ padding: 0.22, maxZoom: 1 }}
            minZoom={0.25}
            maxZoom={1.6}
            proOptions={{ hideAttribution: true }}
            className="bg-[#09090b]"
          >
            <Background
              variant={BackgroundVariant.Dots}
              gap={20}
              size={1.2}
              color="#27272a"
            />
            <Controls showInteractive={false} />
          </ReactFlow>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-zinc-500">
            <GitBranch className="size-6 text-zinc-600" />
            <p className="text-xs">No indexed files available to graph.</p>
          </div>
        )}

        {/* Selected node quick-action overlay */}
        <AnimatePresence>
          {activeFile && (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 10 }}
              transition={{ duration: 0.16 }}
              className="absolute bottom-3 left-1/2 z-10 flex max-w-[92%] -translate-x-1/2 items-center gap-2 rounded-lg border border-zinc-700/90 bg-[#111114]/95 px-3 py-2 shadow-xl shadow-black/60 backdrop-blur-md"
            >
              <FileCode2 className="size-3.5 shrink-0 text-emerald-400" />
              <span className="max-w-[240px] truncate font-mono text-xs text-zinc-100">
                {activeFile}
              </span>
              <button
                type="button"
                onClick={() => onAskAboutFile(activeFile)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-emerald-500 px-2.5 py-1 text-xs font-medium text-emerald-950 transition-colors hover:bg-emerald-400"
              >
                <MessageSquareCode className="size-3.5" />
                Ask AI
              </button>
              <button
                type="button"
                onClick={onClearActiveFile}
                aria-label="Clear selected file"
                className="rounded p-1 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
              >
                <X className="size-3.5" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
