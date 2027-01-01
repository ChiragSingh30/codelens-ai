export interface ParsedPrSections {
  summary: string;
  bugs: string;
  securityPerformance: string;
  suggestions: string;
}

/**
 * Splits a streamed PR review Markdown response into the 4 required sections:
 * Summary, Potential Bugs, Security/Performance Issues, and Actionable Suggestions.
 */
export function parsePrReviewSections(raw: string): ParsedPrSections {
  const sections: ParsedPrSections = {
    summary: "",
    bugs: "",
    securityPerformance: "",
    suggestions: "",
  };

  if (!raw.trim()) return sections;

  const headingRegex = /^##\s+(.+)$/gm;
  const matches: Array<{ title: string; start: number; bodyStart: number }> = [];
  let match: RegExpExecArray | null;

  while ((match = headingRegex.exec(raw)) !== null) {
    matches.push({
      title: match[1].trim().toLowerCase(),
      start: match.index,
      bodyStart: match.index + match[0].length,
    });
  }

  if (matches.length === 0) {
    sections.summary = raw.trim();
    return sections;
  }

  // Capture any intro text before first heading into summary
  if (matches[0].start > 0) {
    const preamble = raw.slice(0, matches[0].start).trim();
    if (preamble) {
      sections.summary = preamble;
    }
  }

  matches.forEach((current, idx) => {
    const end = idx + 1 < matches.length ? matches[idx + 1].start : raw.length;
    const body = raw.slice(current.bodyStart, end).trim();

    if (current.title.includes("summary")) {
      sections.summary = sections.summary
        ? `${sections.summary}\n\n${body}`
        : body;
    } else if (current.title.includes("bug")) {
      sections.bugs = body;
    } else if (
      current.title.includes("security") ||
      current.title.includes("performance")
    ) {
      sections.securityPerformance = body;
    } else if (current.title.includes("suggestion") || current.title.includes("action")) {
      sections.suggestions = body;
    } else {
      sections.summary = sections.summary
        ? `${sections.summary}\n\n### ${current.title}\n${body}`
        : body;
    }
  });

  return sections;
}
