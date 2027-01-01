import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, repos } from "@/db";
import { WorkspaceClient } from "@/components/workspace-client";
import { serializeRepo } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function WorkspacePage(context: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await context.params;
  const check = z.string().uuid().safeParse(id);
  if (!check.success) {
    notFound();
  }

  const db = getDb();
  const [repo] = await db
    .select()
    .from(repos)
    .where(eq(repos.id, check.data))
    .limit(1);

  if (!repo || repo.status !== "ready") {
    notFound();
  }

  return <WorkspaceClient repo={serializeRepo(repo)} />;
}
