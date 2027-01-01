import { desc, eq } from "drizzle-orm";
import { getDb, repos } from "@/db";
import { LandingClient } from "@/components/landing-client";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  let recentRepos: Array<{
    id: string;
    owner: string;
    name: string;
    indexedFileCount: number;
    language: string | null;
  }> = [];

  try {
    const db = getDb();
    recentRepos = await db
      .select({
        id: repos.id,
        owner: repos.owner,
        name: repos.name,
        indexedFileCount: repos.indexedFileCount,
        language: repos.language,
      })
      .from(repos)
      .where(eq(repos.status, "ready"))
      .orderBy(desc(repos.updatedAt))
      .limit(6);
  } catch {
    // Allow landing page to render gracefully even if DB is temporarily unreachable
    recentRepos = [];
  }

  return <LandingClient recentRepos={recentRepos} />;
}
