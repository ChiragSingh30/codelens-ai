"use client";

import React, { isValidElement } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import { FileCode2 } from "lucide-react";
import { CopyButton } from "@/components/copy-button";
import { cn } from "@/lib/utils";

interface MarkdownRendererProps {
  content: string;
  indexedFiles?: string[];
  onCiteFile?: (filePath: string) => void;
  className?: string;
}

function extractNodeText(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractNodeText).join("");
  }
  if (isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractNodeText(node.props.children);
  }
  return "";
}

function matchIndexedFile(
  rawText: string,
  indexedFiles: string[]
): string | null {
  const cleaned = rawText
    .trim()
    .replace(/^['"`]|['"`]$/g, "")
    .replace(/:\d+(?::\d+)?$/, "");
  if (!cleaned || cleaned.includes(" ") || cleaned.length < 3) return null;
  if (indexedFiles.includes(cleaned)) return cleaned;
  const normalized = cleaned.replace(/^\.\//, "");
  if (indexedFiles.includes(normalized)) return normalized;
  if (cleaned.includes("/")) {
    const suffixMatch = indexedFiles.find((f) => f.endsWith(`/${normalized}`));
    if (suffixMatch) return suffixMatch;
  }
  return null;
}

export function MarkdownRenderer({
  content,
  indexedFiles = [],
  onCiteFile,
  className,
}: MarkdownRendererProps) {
  return (
    <div
      className={cn(
        "space-y-2.5 text-[13.5px] leading-relaxed text-zinc-200",
        className
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlight]}
        components={{
          h1: ({ children }) => (
            <h1 className="mt-3 text-base font-semibold tracking-tight text-zinc-50">
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="mt-3 text-[15px] font-semibold tracking-tight text-zinc-50">
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="mt-2.5 text-sm font-semibold text-zinc-100">
              {children}
            </h3>
          ),
          p: ({ children }) => (
            <p className="leading-relaxed text-zinc-200/95">{children}</p>
          ),
          ul: ({ children }) => (
            <ul className="ml-4 list-disc space-y-1 text-zinc-200/95 marker:text-zinc-500">
              {children}
            </ul>
          ),
          ol: ({ children }) => (
            <ol className="ml-4 list-decimal space-y-1 text-zinc-200/95 marker:text-zinc-500">
              {children}
            </ol>
          ),
          li: ({ children }) => <li className="pl-0.5">{children}</li>,
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noreferrer noopener"
              className="text-cyan-400 underline decoration-cyan-500/40 underline-offset-2 hover:text-cyan-300"
            >
              {children}
            </a>
          ),
          strong: ({ children }) => (
            <strong className="font-semibold text-zinc-50">{children}</strong>
          ),
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 border-emerald-500/50 pl-3 text-zinc-300 italic">
              {children}
            </blockquote>
          ),
          hr: () => <hr className="my-3 border-zinc-800" />,
          table: ({ children }) => (
            <div className="my-2 overflow-x-auto rounded-md border border-zinc-800">
              <table className="w-full text-left text-xs">{children}</table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-zinc-900 text-zinc-300">{children}</thead>
          ),
          th: ({ children }) => (
            <th className="border-b border-zinc-800 px-3 py-1.5 font-medium">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="border-b border-zinc-800/60 px-3 py-1.5 text-zinc-300">
              {children}
            </td>
          ),
          pre: ({ children }) => {
            const rawText = extractNodeText(children).replace(/\n$/, "");
            let language = "code";
            if (
              isValidElement<{ className?: string }>(children) &&
              typeof children.props.className === "string"
            ) {
              const langMatch = children.props.className.match(
                /language-([a-zA-Z0-9_-]+)/
              );
              if (langMatch?.[1]) language = langMatch[1];
            }

            return (
              <div className="my-2.5 overflow-hidden rounded-lg border border-zinc-800 bg-[#0d0d10]">
                <div className="flex items-center justify-between border-b border-zinc-800/90 bg-zinc-900/70 px-3 py-1.5">
                  <span className="font-mono text-[10px] tracking-wider text-zinc-400 uppercase">
                    {language}
                  </span>
                  <CopyButton text={rawText} />
                </div>
                <pre className="overflow-x-auto p-3 font-mono text-[12px] leading-relaxed">
                  {children}
                </pre>
              </div>
            );
          },
          code: ({ className: codeClassName, children }) => {
            const isBlock =
              typeof codeClassName === "string" &&
              /(language-|hljs)/.test(codeClassName);

            if (isBlock) {
              return <code className={codeClassName}>{children}</code>;
            }

            const raw = extractNodeText(children);
            const matchedFile =
              onCiteFile && indexedFiles.length > 0
                ? matchIndexedFile(raw, indexedFiles)
                : null;

            if (matchedFile && onCiteFile) {
              return (
                <button
                  type="button"
                  onClick={() => onCiteFile(matchedFile)}
                  title={`Highlight ${matchedFile} in File Explorer & Node Flow`}
                  className="mx-0.5 inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 align-baseline font-mono text-[11.5px] text-emerald-300 transition-colors hover:border-emerald-400/60 hover:bg-emerald-500/20"
                >
                  <FileCode2 className="size-3 shrink-0" />
                  <span>{raw}</span>
                </button>
              );
            }

            return (
              <code className="rounded border border-zinc-800 bg-zinc-900/90 px-1.5 py-0.5 font-mono text-[12px] text-cyan-200/95">
                {children}
              </code>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
