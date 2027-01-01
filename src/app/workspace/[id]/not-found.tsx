import Link from "next/link";
import { ArrowLeft, Code2 } from "lucide-react";

export default function WorkspaceNotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#09090b] px-6 text-center">
      <div className="mb-4 flex size-10 items-center justify-center rounded-lg border border-zinc-800 bg-[#111114] text-emerald-400">
        <Code2 className="size-5" />
      </div>
      <h1 className="text-xl font-semibold text-zinc-100">
        Workspace not found
      </h1>
      <p className="mt-2 max-w-sm text-sm text-zinc-400">
        This repository hasn&apos;t been indexed yet or the workspace link is
        invalid.
      </p>
      <Link
        href="/"
        className="mt-6 inline-flex h-10 items-center gap-2 rounded-lg bg-emerald-500 px-4 text-sm font-semibold text-emerald-950 transition-colors hover:bg-emerald-400"
      >
        <ArrowLeft className="size-4" />
        Back to CodeLens AI
      </Link>
    </main>
  );
}
