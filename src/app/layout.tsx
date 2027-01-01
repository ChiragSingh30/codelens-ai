import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { MotionProvider } from "@/components/providers/motion-provider";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "CodeLens AI — Interactive Codebase Reader & Automated PR Reviewer",
  description:
    "Understand any public GitHub repository in seconds with interactive node flows, pgvector RAG chat with exact file citations, and automated Pull Request reviews.",
  openGraph: {
    title: "CodeLens AI",
    description:
      "Instant codebase architecture node flows, RAG chat with exact file citations, and automated PR reviews.",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body
        className={`${geistSans.variable} ${geistMono.variable} min-h-screen bg-[#09090b] font-sans text-zinc-100 antialiased selection:bg-emerald-500/30 selection:text-emerald-100`}
      >
        <MotionProvider>
          {children}
          <Toaster richColors position="bottom-right" theme="dark" />
        </MotionProvider>
      </body>
    </html>
  );
}
