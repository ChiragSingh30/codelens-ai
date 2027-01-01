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
import {
  AlertTriangle,
  CheckCircle2,
  FileDiff,
  GitPullRequest,
  ShieldAlert,
} from "lucide-react";
import {
  buildPrDiffGraph,
  type PrFlowNode,
  type PrNodeKind,
} from "@/lib/architecture-graph";
import type { ParsedPrSections } from "@/lib/pr-sections";
import { cn } from "@/lib/utils";

const PR_NODE_STYLES: Record<
  PrNodeKind,
  {
    border: string;
    badge: string;
    iconColor: string;
  }
> = {
  trigger: {
    border: "border-cyan-500/50 bg-[#0f1419]/95",
    badge: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30",
    iconColor: "text-cyan-400",
  },
  file: {
    border: "border-zinc-800 bg-[#111114]/95",
    badge: "bg-zinc-800 text-zinc-300 border-zinc-700",
    iconColor: "text-zinc-400",
  },
  bugs: {
    border: "border-amber-500/45 bg-[#16130d]/95",
    badge: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    iconColor: "text-amber-400",
  },
  security: {
    border: "border-red-500/45 bg-[#170f10]/95",
    badge: "bg-red-500/15 text-red-300 border-red-500/30",
    iconColor: "text-red-400",
  },
  suggestions: {
    border: "border-emerald-500/45 bg-[#0d1612]/95",
    badge: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    iconColor: "text-emerald-400",
  },
};

function PrFlowNodeCard({ data }: NodeProps<PrFlowNode>) {
  const style = PR_NODE_STYLES[data.kind];

  const Icon =
    data.kind === "trigger"
      ? GitPullRequest
      : data.kind === "bugs"
        ? AlertTriangle
        : data.kind === "security"
          ? ShieldAlert
          : data.kind === "suggestions"
            ? CheckCircle2
            : FileDiff;

  return (
    <div
      className={cn(
        "w-[215px] rounded-lg border px-3 py-2.5 shadow-lg shadow-black/40",
        style.border
      )}
    >
      {data.kind !== "trigger" && (
        <Handle
          type="target"
          position={Position.Left}
          className="!size-2 !border-zinc-700 !bg-zinc-600"
        />
      )}
      {data.kind !== "bugs" &&
        data.kind !== "security" &&
        data.kind !== "suggestions" && (
          <Handle
            type="source"
            position={Position.Right}
            className="!size-2 !border-zinc-700 !bg-zinc-600"
          />
        )}

      <div className="mb-1 flex items-center justify-between gap-2">
        <Icon className={cn("size-3.5 shrink-0", style.iconColor)} />
        {data.badge && (
          <span
            className={cn(
              "max-w-[140px] truncate rounded border px-1.5 py-0.5 font-mono text-[9px] font-medium tracking-wider uppercase",
              style.badge
            )}
          >
            {data.badge}
          </span>
        )}
      </div>
      <p className="truncate font-mono text-[12px] font-semibold text-zinc-100">
        {data.title}
      </p>
      <p className="mt-0.5 truncate font-mono text-[10px] text-zinc-400">
        {data.subtitle}
      </p>
    </div>
  );
}

const NODE_TYPES: NodeTypes = {
  prNode: PrFlowNodeCard,
};

interface PrDiffFlowProps {
  prNumber: number | null;
  prTitle: string;
  headRef: string;
  baseRef: string;
  reviewedFiles: string[];
  skippedFileCount: number;
  sections: ParsedPrSections;
  isReviewing: boolean;
  hasReview: boolean;
}

export function PrDiffFlow({
  prNumber,
  prTitle,
  headRef,
  baseRef,
  reviewedFiles,
  skippedFileCount,
  sections,
  isReviewing,
  hasReview,
}: PrDiffFlowProps) {
  const { nodes, edges } = useMemo(() => {
    if (prNumber === null) return { nodes: [], edges: [] };
    return buildPrDiffGraph({
      prNumber,
      prTitle,
      headRef,
      baseRef,
      reviewedFiles,
      skippedFileCount,
      sections,
      isReviewing,
      hasReview,
    });
  }, [
    prNumber,
    prTitle,
    headRef,
    baseRef,
    reviewedFiles,
    skippedFileCount,
    sections,
    isReviewing,
    hasReview,
  ]);

  return (
    <div className="relative flex h-full min-h-[420px] w-full flex-col bg-[#09090b]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/90 bg-[#0d0d10]/90 px-3.5 py-2">
        <div className="flex items-center gap-2">
          <FileDiff className="size-3.5 text-cyan-400" />
          <span className="text-xs font-semibold tracking-wide text-zinc-200 uppercase">
            Visual Diff Flow
          </span>
        </div>

        <div className="flex items-center gap-1.5 font-mono text-[10px] text-zinc-400">
          <span className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5">
            <span className="size-1.5 rounded-full bg-amber-400" />
            Bugs
          </span>
          <span className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5">
            <span className="size-1.5 rounded-full bg-red-400" />
            Security/Perf
          </span>
          <span className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5">
            <span className="size-1.5 rounded-full bg-emerald-400" />
            Fix Path
          </span>
        </div>
      </div>

      <div className="relative h-[460px] min-h-[380px] w-full flex-1">
        {prNumber !== null ? (
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            fitView
            fitViewOptions={{ padding: 0.22, maxZoom: 1 }}
            minZoom={0.3}
            maxZoom={1.5}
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
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-zinc-500">
            <GitPullRequest className="size-7 text-zinc-700" />
            <p className="text-sm font-medium text-zinc-300">
              Select a Pull Request
            </p>
            <p className="max-w-xs text-xs text-zinc-500">
              Pick an open PR from the left panel to visualize changed files and
              stream an automated AI code review.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
