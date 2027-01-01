import { z } from "zod";

const serverEnvSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  DIRECT_URL: z.string().optional(),
  GOOGLE_GENERATIVE_AI_API_KEY: z
    .string()
    .min(1, "GOOGLE_GENERATIVE_AI_API_KEY is required"),
  GITHUB_TOKEN: z.string().optional(),
  NEXT_PUBLIC_APP_URL: z.string().url().optional(),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function getDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "Missing DATABASE_URL environment variable. Copy .env.example to .env.local and configure your Supabase PostgreSQL URL."
    );
  }
  return url;
}

export function getGeminiApiKey(): string {
  const key = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!key) {
    throw new Error(
      "Missing GOOGLE_GENERATIVE_AI_API_KEY environment variable. Add your Google AI Studio key to .env.local."
    );
  }
  return key;
}

export function getGithubToken(): string | undefined {
  const token = process.env.GITHUB_TOKEN?.trim();
  return token && token.length > 0 ? token : undefined;
}

export function validateServerEnv(): ServerEnv {
  return serverEnvSchema.parse(process.env);
}
