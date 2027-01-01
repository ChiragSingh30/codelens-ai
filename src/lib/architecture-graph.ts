import type { Edge, Node } from "@xyflow/react";
import type { IndexedFileEntry } from "@/db/schema";
import type { DetectedImportEdge } from "@/app/api/repos/[id]/graph/route";
import type { ParsedPrSections } from "@/lib/pr-sections";

export type ArchitectureLayer = "entry" | "api" | "core" | "data" | "config";

export interface ArchNodeData extends Record<string, unknown> {
  filePath: string;
  label: string;
  folder: string;
  language: string;
  layer: ArchitectureLayer;
  isEntryPoint: boolean;
  isActive: boolean;
  isCited: boolean;
  isPulsing: boolean;
}

export type ArchFlowNode = Node<ArchNodeData, "archFile">;

export type ArchFlowEdge = Edge;

const LAYER_ORDER: ArchitectureLayer[] = [
  "entry",
  "api",
  "core",
  "data",
  "config",
];

export const LAYER_META: Record<
  ArchitectureLayer,
  { title: string; accent: string; badgeClass: string; borderClass: string }
> = {
  entry: {
    title: "Entry / UI",
    accent: "#10b981",
    badgeClass: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    borderClass: "border-emerald-500/40",
  },
  api: {
    title: "API Routes",
    accent: "#22d3ee",
    badgeClass: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30",
    borderClass: "border-cyan-500/40",
  },
  core: {
    title: "Core / Lib",
    accent: "#a78bfa",
    badgeClass: "bg-violet-500/15 text-violet-300 border-violet-500/30",
    borderClass: "border-violet-500/40",
  },
  data: {
    title: "DB / Schema",
    accent: "#fbbf24",
    badgeClass: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    borderClass: "border-amber-500/40",
  },
  config: {
    title: "Config / Docs",
    accent: "#71717a",
    badgeClass: "bg-zinc-500/15 text-zinc-300 border-zinc-600/40",
    borderClass: "border-zinc-700/80",
  },
};

export function classifyFileLayer(
  filePath: string,
  entryPointSet: Set<string>
): ArchitectureLayer {
  const lower = filePath.toLowerCase();
  const filename = lower.split("/").pop() ?? lower;

  if (
    /\/api\//.test(lower) ||
    /(^|\/)(route|handler|controller|server)\.[a-z0-9]+$/.test(lower)
  ) {
    return "api";
  }

  if (
    /(^|\/)(db|database|prisma|drizzle|schema|models?|migrations?|sql)(\/|\.|$)/.test(
      lower
    ) ||
    lower.endsWith(".sql") ||
    lower.endsWith(".prisma")
  ) {
    return "data";
  }

  if (
    entryPointSet.has(filePath) ||
    /(^|\/)(page|layout|app|main|index)\.(tsx|jsx|ts|js|vue|svelte|py|go|rs)$/.test(
      lower
    ) ||
    /\/components\//.test(lower)
  ) {
    return "entry";
  }

  if (
    lower.endsWith(".md") ||
    lower.endsWith(".mdx") ||
    lower.endsWith(".json") ||
    lower.endsWith(".yaml") ||
    lower.endsWith(".yml") ||
    lower.endsWith(".toml") ||
    filename.includes("config.") ||
    filename === "dockerfile" ||
    filename.startsWith(".env")
  ) {
    return "config";
  }

  return "core";
}

function getFileParts(path: string): { label: string; folder: string } {
  const idx = path.lastIndexOf("/");
  if (idx === -1) return { label: path, folder: "/" };
  return {
    label: path.slice(idx + 1),
    folder: path.slice(0, idx),
  };
}

/**
 * Generates a clean layered left-to-right React Flow graph from indexed files.
 * Uses real import edges when available and gracefully connects adjacent layers otherwise.
 */
export function buildArchitectureGraph(params: {
  files: IndexedFileEntry[];
  entryPoints: string[];
  importEdges: DetectedImportEdge[];
  activeFile: string | null;
  citedFiles: Set<string>;
  pulsingFile: string | null;
}): { nodes: ArchFlowNode[]; edges: ArchFlowEdge[]; layerCounts: Record<ArchitectureLayer, number> } {
  const {
    files,
    entryPoints,
    importEdges,
    activeFile,
    citedFiles,
    pulsingFile,
  } = params;

  const entryPointSet = new Set(entryPoints);
  const buckets: Record<ArchitectureLayer, IndexedFileEntry[]> = {
    entry: [],
    api: [],
    core: [],
    data: [],
    config: [],
  };

  // Cap visual graph cleanly at 28 nodes for readability (prioritizing entry points & core files)
  const prioritized = [...files].sort((a, b) => {
    const aEntry = entryPointSet.has(a.path) ? 1 : 0;
    const bEntry = entryPointSet.has(b.path) ? 1 : 0;
    if (bEntry !== aEntry) return bEntry - aEntry;
    const aActive = a.path === activeFile ? 1 : 0;
    const bActive = b.path === activeFile ? 1 : 0;
    if (bActive !== aActive) return bActive - aActive;
    const aCited = citedFiles.has(a.path) ? 1 : 0;
    const bCited = citedFiles.has(b.path) ? 1 : 0;
    if (bCited !== aCited) return bCited - aCited;
    return a.path.localeCompare(b.path);
  });

  const maxPerLayer = 7;
  const includedPaths = new Set<string>();

  for (const file of prioritized) {
    const layer = classifyFileLayer(file.path, entryPointSet);
    if (
      buckets[layer].length < maxPerLayer ||
      file.path === activeFile ||
      citedFiles.has(file.path)
    ) {
      buckets[layer].push(file);
      includedPaths.add(file.path);
    }
  }

  const layerCounts: Record<ArchitectureLayer, number> = {
    entry: buckets.entry.length,
    api: buckets.api.length,
    core: buckets.core.length,
    data: buckets.data.length,
    config: buckets.config.length,
  };

  const activeLayers = LAYER_ORDER.filter((l) => buckets[l].length > 0);
  const colSpacing = 270;
  const rowSpacing = 92;

  const nodes: ArchFlowNode[] = [];
  activeLayers.forEach((layer, colIdx) => {
    const list = buckets[layer];
    const totalHeight = (list.length - 1) * rowSpacing;
    const yOffset = -totalHeight / 2 + 220;

    list.forEach((file, rowIdx) => {
      const { label, folder } = getFileParts(file.path);
      nodes.push({
        id: file.path,
        type: "archFile",
        position: {
          x: colIdx * colSpacing + 40,
          y: yOffset + rowIdx * rowSpacing,
        },
        data: {
          filePath: file.path,
          label,
          folder,
          language: file.language,
          layer,
          isEntryPoint: entryPointSet.has(file.path),
          isActive: file.path === activeFile,
          isCited: citedFiles.has(file.path),
          isPulsing: file.path === pulsingFile,
        },
      });
    });
  });

  const edges: ArchFlowEdge[] = [];
  const edgeKeys = new Set<string>();

  // 1. Add real import edges between visible nodes
  for (const edge of importEdges) {
    if (!includedPaths.has(edge.source) || !includedPaths.has(edge.target)) {
      continue;
    }
    const id = `${edge.source}=>${edge.target}`;
    if (edgeKeys.has(id)) continue;
    edgeKeys.add(id);

    const highlighted =
      edge.source === activeFile ||
      edge.target === activeFile ||
      (citedFiles.has(edge.source) && citedFiles.has(edge.target));

    edges.push({
      id,
      source: edge.source,
      target: edge.target,
      animated: highlighted,
      style: {
        stroke: highlighted ? "#10b981" : "#3f3f46",
        strokeWidth: highlighted ? 2 : 1.25,
        opacity: highlighted ? 0.95 : 0.65,
      },
    });
  }

  // 2. Fallback: connect representative nodes between adjacent layers when few real imports are resolved
  if (edges.length < 3 && activeLayers.length > 1) {
    for (let i = 0; i < activeLayers.length - 1; i++) {
      const fromList = buckets[activeLayers[i]];
      const toList = buckets[activeLayers[i + 1]];
      if (!fromList.length || !toList.length) continue;

      const sourceNode = fromList[0];
      const targets = toList.slice(0, Math.min(3, toList.length));
      for (const targetNode of targets) {
        const id = `layer:${sourceNode.path}=>${targetNode.path}`;
        if (edgeKeys.has(id)) continue;
        edgeKeys.add(id);
        const highlighted =
          sourceNode.path === activeFile || targetNode.path === activeFile;
        edges.push({
          id,
          source: sourceNode.path,
          target: targetNode.path,
          animated: highlighted,
          style: {
            stroke: highlighted ? "#22d3ee" : "#3f3f46",
            strokeWidth: highlighted ? 1.8 : 1.15,
            strokeDasharray: "4 4",
            opacity: highlighted ? 0.9 : 0.55,
          },
        });
      }
    }
  }

  return { nodes, edges, layerCounts };
}

export type PrNodeKind = "trigger" | "file" | "bugs" | "security" | "suggestions";

export interface PrNodeData extends Record<string, unknown> {
  kind: PrNodeKind;
  title: string;
  subtitle: string;
  badge?: string;
}

export type PrFlowNode = Node<PrNodeData, "prNode">;

export type PrFlowEdge = Edge;

function hasSubstantiveIssues(text: string): boolean {
  const cleaned = text.trim().toLowerCase();
  if (!cleaned) return false;
  if (
    /^[-*]?\s*(none|no\s+(significant|critical|major|obvious|potential|security|performance|concrete)?\s*(bugs|issues|vulnerabilities|regressions|problems)?\s*(were\s+)?(found|detected|identified|introduced))/i.test(
      cleaned
    )
  ) {
    return false;
  }
  return cleaned.length > 18;
}

export function buildPrDiffGraph(params: {
  prNumber: number;
  prTitle: string;
  headRef: string;
  baseRef: string;
  reviewedFiles: string[];
  skippedFileCount: number;
  sections: ParsedPrSections;
  isReviewing: boolean;
  hasReview: boolean;
}): { nodes: PrFlowNode[]; edges: PrFlowEdge[] } {
  const {
    prNumber,
    prTitle,
    headRef,
    baseRef,
    reviewedFiles,
    skippedFileCount,
    sections,
    isReviewing,
    hasReview,
  } = params;

  const nodes: PrFlowNode[] = [];
  const edges: PrFlowEdge[] = [];

  // Column 1: PR Trigger
  const triggerId = "pr-trigger";
  nodes.push({
    id: triggerId,
    type: "prNode",
    position: { x: 40, y: 170 },
    data: {
      kind: "trigger",
      title: `PR #${prNumber}`,
      subtitle: `${headRef} → ${baseRef}`,
      badge: prTitle.length > 34 ? `${prTitle.slice(0, 34)}…` : prTitle,
    },
  });

  // Column 2: Modified files
  const displayFiles =
    reviewedFiles.length > 0
      ? reviewedFiles.slice(0, 7)
      : ["Run Review PR to map diff"];

  const rowGap = 78;
  const startY = 170 - ((displayFiles.length - 1) * rowGap) / 2;

  const fileNodeIds: string[] = [];
  displayFiles.forEach((filePath, idx) => {
    const id = `file-${idx}`;
    fileNodeIds.push(id);
    const label =
      filePath.includes("/") ? filePath.split("/").pop() ?? filePath : filePath;
    const folder =
      filePath.includes("/")
        ? filePath.slice(0, filePath.lastIndexOf("/"))
        : reviewedFiles.length > 0
          ? "root"
          : "Pending diff fetch";

    nodes.push({
      id,
      type: "prNode",
      position: { x: 310, y: startY + idx * rowGap },
      data: {
        kind: "file",
        title: label,
        subtitle: folder,
        badge:
          idx === displayFiles.length - 1 &&
          reviewedFiles.length + skippedFileCount > displayFiles.length
            ? `+${reviewedFiles.length + skippedFileCount - displayFiles.length} more`
            : undefined,
      },
    });

    edges.push({
      id: `${triggerId}->${id}`,
      source: triggerId,
      target: id,
      animated: isReviewing,
      style: {
        stroke: isReviewing ? "#22d3ee" : "#3f3f46",
        strokeWidth: 1.5,
      },
    });
  });

  // Column 3: Review Outcome Branches
  const bugsFlagged = hasReview && hasSubstantiveIssues(sections.bugs);
  const secFlagged =
    hasReview && hasSubstantiveIssues(sections.securityPerformance);
  const hasSuggestions = hasReview && sections.suggestions.trim().length > 10;

  const outcomes: Array<{
    id: string;
    kind: PrNodeKind;
    y: number;
    title: string;
    subtitle: string;
    badge: string;
    color: string;
    active: boolean;
  }> = [
    {
      id: "outcome-bugs",
      kind: "bugs",
      y: 65,
      title: "Potential Bugs",
      subtitle: !hasReview
        ? isReviewing
          ? "Scanning diff..."
          : "Awaiting review"
        : bugsFlagged
          ? "Findings detected"
          : "No critical bugs found",
      badge: bugsFlagged ? "CHECK" : hasReview ? "CLEAR" : "IDLE",
      color: bugsFlagged ? "#f59e0b" : "#3f3f46",
      active: bugsFlagged || isReviewing,
    },
    {
      id: "outcome-security",
      kind: "security",
      y: 170,
      title: "Security & Perf",
      subtitle: !hasReview
        ? isReviewing
          ? "Auditing risks..."
          : "Awaiting review"
        : secFlagged
          ? "Issues flagged"
          : "No major risks flagged",
      badge: secFlagged ? "FLAGGED" : hasReview ? "CLEAR" : "IDLE",
      color: secFlagged ? "#ef4444" : "#3f3f46",
      active: secFlagged || isReviewing,
    },
    {
      id: "outcome-suggestions",
      kind: "suggestions",
      y: 275,
      title: "Validated / Fix Path",
      subtitle: !hasReview
        ? isReviewing
          ? "Drafting fixes..."
          : "Awaiting review"
        : hasSuggestions
          ? "Actionable fixes ready"
          : "Ready to ship",
      badge: hasSuggestions ? "SUGGESTIONS" : hasReview ? "READY" : "IDLE",
      color: hasReview ? "#10b981" : "#3f3f46",
      active: hasReview || isReviewing,
    },
  ];

  for (const outcome of outcomes) {
    nodes.push({
      id: outcome.id,
      type: "prNode",
      position: { x: 590, y: outcome.y },
      data: {
        kind: outcome.kind,
        title: outcome.title,
        subtitle: outcome.subtitle,
        badge: outcome.badge,
      },
    });

    fileNodeIds.forEach((fileId, idx) => {
      // Avoid noisy hairball when many files are modified — connect first 3 + last
      if (fileNodeIds.length > 4 && idx > 2 && idx !== fileNodeIds.length - 1) {
        return;
      }
      edges.push({
        id: `${fileId}->${outcome.id}`,
        source: fileId,
        target: outcome.id,
        animated: outcome.active && (isReviewing || outcome.kind !== "file"),
        style: {
          stroke: outcome.color,
          strokeWidth: outcome.active ? 1.6 : 1.1,
          opacity: outcome.active ? 0.9 : 0.45,
        },
      });
    });
  }

  return { nodes, edges };
}
