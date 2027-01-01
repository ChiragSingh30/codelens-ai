"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ChevronDown,
  ChevronUp,
  FileCode2,
  Loader2,
  MessageSquareCode,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import type { CodeCitation } from "@/db/schema";
import type { DetectedImportEdge } from "@/app/api/repos/[id]/graph/route";
import { ArchitectureFlow } from "@/components/architecture-flow";
import { FileExplorer } from "@/components/file-explorer";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import type { PublicRepo } from "@/lib/types";
import { cn } from "@/lib/utils";

interface UiChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations: CodeCitation[];
  createdAt: string;
}

const STARTER_QUESTIONS = [
  "Give me a quick architecture walkthrough of this repository.",
  "Where are the main entry points and how does startup work?",
  "How is data fetched, validated, and persisted?",
  "Are there any notable patterns or utilities I should know first?",
];

function decodeBase64Json<T>(encoded: string | null): T | null {
  if (!encoded) return null;
  try {
    const binary = atob(encoded);
    const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
    const json = new TextDecoder().decode(bytes);
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

interface CodebaseReaderProps {
  repo: PublicRepo;
  mobileExplorerOpen: boolean;
  onCloseMobileExplorer: () => void;
}

export function CodebaseReader({
  repo,
  mobileExplorerOpen,
  onCloseMobileExplorer,
}: CodebaseReaderProps) {
  const [importEdges, setImportEdges] = useState<DetectedImportEdge[]>([]);
  const [activeFile, setActiveFile] = useState<string | null>(
    repo.entryPoints[0] ?? repo.indexedFiles[0]?.path ?? null
  );
  const [pulsingFile, setPulsingFile] = useState<string | null>(null);
  const [overviewOpen, setOverviewOpen] = useState(true);

  const [messages, setMessages] = useState<UiChatMessage[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const userScrolledUpRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const indexedFilePaths = useMemo(
    () => repo.indexedFiles.map((f) => f.path),
    [repo.indexedFiles]
  );

  // Track all files cited across assistant messages for subtle explorer/graph badges
  const citedFiles = useMemo(() => {
    const set = new Set<string>();
    for (const msg of messages) {
      if (msg.role === "assistant") {
        for (const c of msg.citations ?? []) {
          set.add(c.filePath);
        }
      }
    }
    return set;
  }, [messages]);

  // Fetch detected import edges for the Architecture Flow canvas
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/repos/${repo.id}/graph`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { edges?: DetectedImportEdge[] } | null) => {
        if (!cancelled && data?.edges) {
          setImportEdges(data.edges);
        }
      })
      .catch(() => {
        // Non-fatal: graph gracefully falls back to layered links
      });
    return () => {
      cancelled = true;
    };
  }, [repo.id]);

  // Load persisted chat history for this repo
  useEffect(() => {
    let cancelled = false;
    setLoadingHistory(true);
    fetch(`/api/chat?repoId=${encodeURIComponent(repo.id)}`)
      .then((res) => (res.ok ? res.json() : { messages: [] }))
      .then(
        (data: {
          messages?: Array<{
            id: string;
            role: "user" | "assistant" | "system";
            content: string;
            citations?: CodeCitation[];
            createdAt: string;
          }>;
        }) => {
          if (cancelled) return;
          const cleaned = (data.messages ?? [])
            .filter(
              (m): m is UiChatMessage =>
                m.role === "user" || m.role === "assistant"
            )
            .map((m) => ({
              ...m,
              citations: m.citations ?? [],
            }));
          setMessages(cleaned);
        }
      )
      .catch(() => {
        // Non-fatal
      })
      .finally(() => {
        if (!cancelled) setLoadingHistory(false);
      });
    return () => {
      cancelled = true;
    };
  }, [repo.id]);

  // Smart auto-scroll that respects manual user scrolling
  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    userScrolledUpRef.current = distanceFromBottom > 90;
  }, []);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || userScrolledUpRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, isStreaming]);

  const highlightFile = useCallback((filePath: string) => {
    setActiveFile(filePath);
    setPulsingFile(filePath);
    window.setTimeout(() => {
      setPulsingFile((current) => (current === filePath ? null : current));
    }, 1700);
  }, []);

  const sendMessage = useCallback(
    async (rawQuestion: string) => {
      const question = rawQuestion.trim();
      if (!question || isStreaming) return;

      const userMsg: UiChatMessage = {
        id: `user-${Date.now()}`,
        role: "user",
        content: question,
        citations: [],
        createdAt: new Date().toISOString(),
      };
      const assistantId = `assistant-${Date.now()}`;
      const placeholderAssistant: UiChatMessage = {
        id: assistantId,
        role: "assistant",
        content: "",
        citations: [],
        createdAt: new Date().toISOString(),
      };

      const historyPayload = [...messages, userMsg].map((m) => ({
        role: m.role,
        content: m.content,
      }));

      userScrolledUpRef.current = false;
      setInput("");
      setMessages((prev) => [...prev, userMsg, placeholderAssistant]);
      setIsStreaming(true);

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            repoId: repo.id,
            messages: historyPayload,
          }),
        });

        if (!res.ok) {
          const errData = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(errData.error || `Chat request failed (${res.status}).`);
        }

        const citations =
          decodeBase64Json<CodeCitation[]>(
            res.headers.get("X-CodeLens-Citations")
          ) ?? [];

        if (citations.length > 0) {
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, citations } : m))
          );
        }

        const reader = res.body?.getReader();
        if (!reader) {
          throw new Error("Streaming response body was unavailable.");
        }

        const decoder = new TextDecoder();
        let accumulated = "";

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          accumulated += decoder.decode(value, { stream: true });
          const snapshot = accumulated;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, content: snapshot } : m
            )
          );
        }

        accumulated += decoder.decode();
        if (accumulated.trim()) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, content: accumulated } : m
            )
          );
        }
      } catch (error) {
        const msg =
          error instanceof Error ? error.message : "Failed to get AI response.";
        toast.error(msg);
        setMessages((prev) =>
          prev.filter((m) => m.id !== assistantId || m.content.length > 0)
        );
      } finally {
        setIsStreaming(false);
        textareaRef.current?.focus();
      }
    },
    [isStreaming, messages, repo.id]
  );

  const handleClearChat = async () => {
    if (messages.length === 0 || isStreaming) return;
    try {
      const res = await fetch(
        `/api/chat?repoId=${encodeURIComponent(repo.id)}`,
        { method: "DELETE" }
      );
      if (!res.ok) throw new Error("Could not clear chat history.");
      setMessages([]);
      toast.success("Chat history cleared.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to clear chat."
      );
    }
  };

  const handleAskAboutFile = (filePath: string) => {
    const prompt = `Explain the role and key exports of \`${filePath}\` and how it connects to the rest of the codebase.`;
    void sendMessage(prompt);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(input);
    }
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[250px_minmax(340px,1.15fr)_minmax(340px,1fr)]">
      {/* Desktop Left Panel: File Explorer */}
      <div className="hidden min-h-0 border-r border-zinc-800/90 lg:block">
        <FileExplorer
          files={repo.indexedFiles}
          activeFile={activeFile}
          citedFiles={citedFiles}
          pulsingFile={pulsingFile}
          onSelectFile={highlightFile}
        />
      </div>

      {/* Mobile Drawer: File Explorer */}
      <AnimatePresence>
        {mobileExplorerOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={onCloseMobileExplorer}
              className="fixed inset-0 z-40 bg-black/70 backdrop-blur-[2px] lg:hidden"
            />
            <motion.div
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ duration: 0.2, ease: "easeOut" }}
              className="fixed inset-y-0 left-0 z-50 w-[280px] border-r border-zinc-800 bg-[#111114] shadow-2xl lg:hidden"
            >
              <FileExplorer
                files={repo.indexedFiles}
                activeFile={activeFile}
                citedFiles={citedFiles}
                pulsingFile={pulsingFile}
                onSelectFile={highlightFile}
                onCloseMobile={onCloseMobileExplorer}
              />
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Center Panel: Interactive Architecture Node Flow */}
      <section className="min-h-[380px] border-b border-zinc-800/90 lg:min-h-0 lg:border-r lg:border-b-0">
        <ArchitectureFlow
          files={repo.indexedFiles}
          entryPoints={repo.entryPoints}
          importEdges={importEdges}
          activeFile={activeFile}
          citedFiles={citedFiles}
          pulsingFile={pulsingFile}
          onSelectFile={highlightFile}
          onClearActiveFile={() => setActiveFile(null)}
          onAskAboutFile={handleAskAboutFile}
        />
      </section>

      {/* Right Panel: Collapsible Architecture Overview + Streaming RAG Chat */}
      <section className="flex min-h-[480px] flex-col bg-[#0d0d10] lg:min-h-0">
        {/* Architecture Overview Card */}
        <div className="border-b border-zinc-800/90 bg-[#111114]">
          <button
            type="button"
            onClick={() => setOverviewOpen((prev) => !prev)}
            className="flex w-full items-center justify-between px-4 py-2.5 text-left transition-colors hover:bg-zinc-800/40"
          >
            <span className="flex items-center gap-2 text-xs font-semibold tracking-wide text-zinc-200 uppercase">
              <Sparkles className="size-3.5 text-violet-400" />
              Architecture Overview
            </span>
            {overviewOpen ? (
              <ChevronUp className="size-3.5 text-zinc-400" />
            ) : (
              <ChevronDown className="size-3.5 text-zinc-400" />
            )}
          </button>

          <AnimatePresence initial={false}>
            {overviewOpen && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.16 }}
                className="overflow-hidden"
              >
                <div className="space-y-3 border-t border-zinc-800/60 px-4 py-3">
                  <p className="text-[12.5px] leading-relaxed text-zinc-300">
                    {repo.summary ||
                      repo.description ||
                      "Repository indexed and ready for codebase questions."}
                  </p>

                  {repo.techStack.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {repo.techStack.map((tech) => (
                        <span
                          key={tech}
                          className="rounded border border-zinc-700/80 bg-zinc-900 px-2 py-0.5 font-mono text-[10.5px] text-zinc-300"
                        >
                          {tech}
                        </span>
                      ))}
                    </div>
                  )}

                  {repo.entryPoints.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[10px] text-zinc-500 uppercase">
                        Entry:
                      </span>
                      {repo.entryPoints.map((ep) => (
                        <button
                          key={ep}
                          type="button"
                          onClick={() => highlightFile(ep)}
                          className={cn(
                            "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10.5px] transition-colors",
                            activeFile === ep
                              ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                              : "border-zinc-800 bg-zinc-900/90 text-cyan-300 hover:border-cyan-500/40"
                          )}
                        >
                          <FileCode2 className="size-2.5" />
                          {ep}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Chat Header */}
        <div className="flex items-center justify-between border-b border-zinc-800/80 px-4 py-2">
          <div className="flex items-center gap-2">
            <MessageSquareCode className="size-3.5 text-emerald-400" />
            <span className="text-xs font-semibold tracking-wide text-zinc-200 uppercase">
              RAG Chat
            </span>
          </div>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleClearChat}
              disabled={isStreaming}
              className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-40"
            >
              <Trash2 className="size-3" />
              Clear
            </button>
          )}
        </div>

        {/* Messages Feed */}
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          className="flex-1 space-y-4 overflow-y-auto px-4 py-4"
        >
          {loadingHistory ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-zinc-500">
              <Loader2 className="size-3.5 animate-spin text-emerald-400" />
              Loading conversation...
            </div>
          ) : messages.length === 0 ? (
            <div className="space-y-4 py-4">
              <div className="rounded-lg border border-zinc-800/80 bg-[#111114] p-4">
                <p className="text-sm font-medium text-zinc-100">
                  Ask anything about{" "}
                  <span className="font-mono text-emerald-400">
                    {repo.owner}/{repo.name}
                  </span>
                </p>
                <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                  Answers are retrieved from {repo.chunkCount} embedded code
                  chunks using pgvector cosine search with clickable file
                  citations.
                </p>
              </div>

              <div className="grid gap-2">
                {STARTER_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void sendMessage(q)}
                    className="rounded-lg border border-zinc-800 bg-[#111114]/80 px-3 py-2.5 text-left text-xs text-zinc-300 transition-colors hover:border-emerald-500/40 hover:bg-zinc-900 hover:text-zinc-100"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const uniqueCitedPaths = Array.from(
                new Set((msg.citations ?? []).map((c) => c.filePath))
              );

              if (msg.role === "user") {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[88%] rounded-xl border border-emerald-500/25 bg-emerald-500/12 px-3.5 py-2.5 text-[13px] leading-relaxed text-emerald-50">
                      {msg.content}
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={msg.id}
                  className="rounded-xl border border-zinc-800/90 bg-[#111114] p-3.5"
                >
                  {msg.content ? (
                    <MarkdownRenderer
                      content={msg.content}
                      indexedFiles={indexedFilePaths}
                      onCiteFile={highlightFile}
                    />
                  ) : (
                    <div className="flex items-center gap-2 text-xs text-zinc-400">
                      <Loader2 className="size-3.5 animate-spin text-emerald-400" />
                      Searching vectors &amp; drafting answer...
                    </div>
                  )}

                  {uniqueCitedPaths.length > 0 && (
                    <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-zinc-800/80 pt-2.5">
                      <span className="font-mono text-[10px] text-zinc-500 uppercase">
                        Sources:
                      </span>
                      {uniqueCitedPaths.slice(0, 6).map((fp) => (
                        <button
                          key={fp}
                          type="button"
                          onClick={() => highlightFile(fp)}
                          className={cn(
                            "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10.5px] transition-colors",
                            activeFile === fp
                              ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-200"
                              : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-violet-500/50 hover:text-violet-200"
                          )}
                        >
                          <FileCode2 className="size-2.5 shrink-0" />
                          <span className="max-w-[180px] truncate">{fp}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Composer */}
        <div className="border-t border-zinc-800/90 bg-[#111114] p-3">
          <div className="flex items-end gap-2 rounded-lg border border-zinc-800 bg-[#09090b] p-2 focus-within:border-emerald-500/50">
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={isStreaming}
              placeholder="Ask about this codebase... (Enter to send, Shift+Enter for newline)"
              className="max-h-32 min-h-[34px] flex-1 resize-none bg-transparent px-1.5 py-1 text-[13px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none disabled:opacity-50"
            />
            <button
              type="button"
              onClick={() => void sendMessage(input)}
              disabled={isStreaming || !input.trim()}
              aria-label="Send message"
              className="inline-flex h-8 shrink-0 items-center justify-center rounded-md bg-emerald-500 px-3 text-xs font-semibold text-emerald-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isStreaming ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Send className="size-3.5" />
              )}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
