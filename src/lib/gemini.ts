import { GoogleGenAI, Type } from "@google/genai";
import {
  ALL_CATEGORIES,
  type OpportunityCategory,
} from "../../config/sources";
import { createLimiter } from "./async-utils";
import { FriendlyApiError, type TinyFishSearchResult } from "./tinyfish";
import type {
  OpportunityItem,
  OpportunityMode,
  OpportunityType,
  TriagedUrl,
  UnderstoodProfile,
} from "./types";

const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
const geminiExtractLimit = createLimiter(4);

function getGeminiClient(): { ai: GoogleGenAI; model: string } {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new FriendlyApiError(
      "Your API key looks wrong",
      401,
      "GEMINI_API_KEY is missing"
    );
  }
  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  return { ai: new GoogleGenAI({ apiKey }), model };
}

function mapGeminiError(err: unknown): FriendlyApiError {
  if (err instanceof FriendlyApiError) return err;

  const message = err instanceof Error ? err.message : String(err);
  const status =
    typeof (err as { status?: unknown })?.status === "number"
      ? (err as { status: number }).status
      : undefined;

  if (
    status === 401 ||
    status === 403 ||
    /API_KEY_INVALID|API key not valid|invalid api key|PERMISSION_DENIED/i.test(message)
  ) {
    return new FriendlyApiError("Your API key looks wrong", 401, message);
  }
  if (status === 429 || /RESOURCE_EXHAUSTED|429|quota|rate limit/i.test(message)) {
    return new FriendlyApiError("Too many requests, wait a minute", 429, message);
  }
  if (status === 402) {
    return new FriendlyApiError("Daily free limit reached", 402, message);
  }
  return new FriendlyApiError(
    "Gemini could not process the request right now. Please try again.",
    status,
    message
  );
}

function safeParseJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    // Strip markdown fences if ever present
    const cleaned = raw
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```$/i, "")
      .trim();
    try {
      return JSON.parse(cleaned) as T;
    } catch {
      return fallback;
    }
  }
}

export async function understandUserQuery(params: {
  lookingFor: string;
  profile: string;
  selectedCategories?: OpportunityCategory[];
  todayIso: string;
}): Promise<UnderstoodProfile> {
  const { ai, model } = getGeminiClient();
  const hasExplicitCategories =
    params.selectedCategories && params.selectedCategories.length > 0;

  const prompt = `Today's date is ${params.todayIso}.
You are helping an Indian college student find live, currently open opportunities.

Student's goal ("lookingFor"):
${params.lookingFor}

Student's profile:
${params.profile || "Not specified"}

${
  hasExplicitCategories
    ? `User explicitly selected these categories: ${params.selectedCategories!.join(", ")}. You MUST stick to these categories.`
    : `User selected "All" categories. Choose the most relevant categories from: ${ALL_CATEGORIES.join(", ")}.`
}

Return JSON with:
- categories: array chosen strictly from [${ALL_CATEGORIES.map((c) => `"${c}"`).join(", ")}]
- keywords: 5 to 8 specific keywords (e.g. "machine learning", "NLP", "Python", "stipend")
- skills: array of technical or domain skills extracted from the input/profile
- level: one of "1st year", "2nd year", "3rd year", "final year", "graduate"
- location_preference: "remote", a specific city name, or "any"
- search_queries: exactly 5 short, specific search queries combining keywords with opportunity words like "internship apply", "hackathon registration open", "scholarship 2026-27 last date", "fellowship 2027 apply", "open source program apply" (adapt years to ${params.todayIso.slice(0, 4)}/${Number(params.todayIso.slice(0, 4)) + 1}).`;

  try {
    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            categories: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            keywords: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            skills: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            level: { type: Type.STRING },
            location_preference: { type: Type.STRING },
            search_queries: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: [
            "categories",
            "keywords",
            "skills",
            "level",
            "location_preference",
            "search_queries",
          ],
        },
      },
    });

    const parsed = safeParseJson<Partial<UnderstoodProfile>>(response.text, {});

    const validCategories = (parsed.categories || []).filter((c): c is OpportunityCategory =>
      (ALL_CATEGORIES as string[]).includes(c)
    );

    const finalCategories: OpportunityCategory[] = hasExplicitCategories
      ? params.selectedCategories!
      : validCategories.length > 0
      ? validCategories
      : ["Internships", "Hackathons"];

    const validLevels = [
      "1st year",
      "2nd year",
      "3rd year",
      "final year",
      "graduate",
    ] as const;
    const level = validLevels.includes(parsed.level as (typeof validLevels)[number])
      ? (parsed.level as UnderstoodProfile["level"])
      : "3rd year";

    const keywords = (parsed.keywords || [])
      .map((k) => k.trim())
      .filter(Boolean)
      .slice(0, 8);

    const searchQueries = (parsed.search_queries || [])
      .map((q) => q.trim())
      .filter(Boolean)
      .slice(0, 5);

    return {
      categories: finalCategories,
      keywords: keywords.length > 0 ? keywords : [params.lookingFor.slice(0, 40)],
      skills: (parsed.skills || []).map((s) => s.trim()).filter(Boolean),
      level,
      location_preference: parsed.location_preference?.trim() || "any",
      search_queries:
        searchQueries.length > 0 ? searchQueries : [`${params.lookingFor} India apply`],
    };
  } catch (err) {
    throw mapGeminiError(err);
  }
}

export async function triageSearchResults(params: {
  results: TinyFishSearchResult[];
  keywords: string[];
  lookingFor: string;
  todayIso: string;
}): Promise<TriagedUrl[]> {
  if (params.results.length === 0) return [];

  const { ai, model } = getGeminiClient();

  const condensed = params.results.slice(0, 50).map((r) => ({
    title: r.title,
    snippet: r.snippet,
    url: r.url,
    date: r.date || null,
  }));

  const prompt = `Today's date is ${params.todayIso}.
Student goal: ${params.lookingFor}
Keywords: ${params.keywords.join(", ")}

Below are web search results. Pick up to 8 of the MOST promising URLs that look like a SPECIFIC opportunity page (individual internship, hackathon, competition, scholarship, fellowship, open source program) or a live opportunity listing page.
REJECT:
- Listicles ("top 10", "best hackathons", "how to get", "tips", "guide")
- News recaps, blogs, press releases, or winners/results announcements
- Anything clearly past its deadline or from an expired cycle relative to ${params.todayIso}

Return a JSON array of up to 8 objects: [{ "url": "...", "reason": "..." }]

Search results:
${JSON.stringify(condensed, null, 2)}`;

  try {
    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              url: { type: Type.STRING },
              reason: { type: Type.STRING },
            },
            required: ["url", "reason"],
          },
        },
      },
    });

    const parsed = safeParseJson<TriagedUrl[]>(response.text, []);
    const validUrls = new Set(params.results.map((r) => r.url));

    return parsed
      .filter((item) => item?.url && validUrls.has(item.url))
      .slice(0, 8);
  } catch (err) {
    const mapped = mapGeminiError(err);
    if (mapped.status === 401 || mapped.status === 402 || mapped.status === 429) {
      throw mapped;
    }
    console.warn("[Step 3 - Triage] Failed, falling back to top search URLs:", mapped.message);
    return params.results.slice(0, 6).map((r) => ({
      url: r.url,
      reason: "Fallback selection",
    }));
  }
}

interface RawExtractedOpportunity {
  title?: string;
  organization?: string;
  type?: string;
  mode?: string;
  location?: string;
  deadline_text?: string;
  deadline_iso?: string | null;
  eligibility?: string;
  stipend_or_prize?: string | null;
  link?: string;
  evidence?: string;
  keyword_matches?: string[];
  fit_score?: number;
  why_it_fits?: string;
}

const VALID_TYPES = new Set<OpportunityType>([
  "Internship",
  "Hackathon",
  "Competition",
  "Scholarship",
  "Fellowship",
  "Open Source",
]);

const VALID_MODES = new Set<OpportunityMode>([
  "Online",
  "In-person",
  "Hybrid",
  "Remote",
  "Unknown",
]);

function normalizeUrl(candidate: string | undefined, fallback: string): string {
  if (!candidate) return fallback;
  const trimmed = candidate.trim();
  if (!trimmed) return fallback;
  try {
    const u = new URL(trimmed, fallback);
    if (u.protocol === "http:" || u.protocol === "https:") {
      return u.toString();
    }
    return fallback;
  } catch {
    return fallback;
  }
}

function normalizeIsoDate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const parsed = new Date(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  return trimmed;
}

export async function extractOpportunitiesFromPage(params: {
  text: string;
  pageUrl: string;
  sourceName: string;
  sourceUrl: string;
  todayIso: string;
  keywords: string[];
  profile: string;
  lookingFor: string;
}): Promise<OpportunityItem[]> {
  return geminiExtractLimit(async () => {
    const { ai, model } = getGeminiClient();
    const truncatedText = params.text.slice(0, 20_000);

    const prompt = `Today's date: ${params.todayIso}
Source Name: ${params.sourceName}
Page URL: ${params.pageUrl}
Student Goal: ${params.lookingFor}
Student Profile: ${params.profile || "Indian college student"}
Keywords: ${params.keywords.join(", ")}

Extract ONLY real, specific opportunities that are currently open or upcoming as of today (${params.todayIso}). Ignore ads, navigation, and expired items. If the page only shows past dates or the program is between cycles, return an empty array. NEVER invent or guess deadlines. Return a JSON array, max 10 items:
[{ title, organization, type (Internship|Hackathon|Competition|Scholarship|Fellowship|Open Source), mode (Online|In-person|Hybrid|Remote|Unknown), location, deadline_text, deadline_iso (YYYY-MM-DD or null), eligibility (one line), stipend_or_prize (or null), link (the specific opportunity URL if present in the page, otherwise the page URL), evidence (short quote from the page showing the deadline or open status), keyword_matches (which user keywords it matches), fit_score (1-10, based on keywords, skills, level, location), why_it_fits (one sentence written directly to the student) }]

Page Content:
"""
${truncatedText}
"""`;

    try {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                organization: { type: Type.STRING },
                type: { type: Type.STRING },
                mode: { type: Type.STRING },
                location: { type: Type.STRING },
                deadline_text: { type: Type.STRING },
                deadline_iso: { type: Type.STRING, nullable: true },
                eligibility: { type: Type.STRING },
                stipend_or_prize: { type: Type.STRING, nullable: true },
                link: { type: Type.STRING },
                evidence: { type: Type.STRING },
                keyword_matches: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                fit_score: { type: Type.NUMBER },
                why_it_fits: { type: Type.STRING },
              },
              required: [
                "title",
                "organization",
                "type",
                "mode",
                "location",
                "deadline_text",
                "eligibility",
                "link",
                "evidence",
                "keyword_matches",
                "fit_score",
                "why_it_fits",
              ],
            },
          },
        },
      });

      const rawItems = safeParseJson<RawExtractedOpportunity[]>(response.text, []);
      if (!Array.isArray(rawItems)) return [];

      return rawItems
        .slice(0, 10)
        .filter((item) => Boolean(item?.title?.trim()))
        .map((item, idx): OpportunityItem => {
          const type: OpportunityType = VALID_TYPES.has(item.type as OpportunityType)
            ? (item.type as OpportunityType)
            : "Competition";

          const mode: OpportunityMode = VALID_MODES.has(item.mode as OpportunityMode)
            ? (item.mode as OpportunityMode)
            : "Unknown";

          const deadlineIso = normalizeIsoDate(item.deadline_iso);
          const deadlineText = deadlineIso
            ? item.deadline_text?.trim() || deadlineIso
            : "Deadline not listed - check link";

          const fitRaw = Number(item.fit_score);
          const fitScore = Number.isFinite(fitRaw)
            ? Math.max(1, Math.min(10, Math.round(fitRaw)))
            : 5;

          const link = normalizeUrl(item.link, params.pageUrl);

          return {
            id: `${params.sourceName}-${idx}-${Buffer.from(link).toString("base64url").slice(0, 10)}`,
            title: item.title!.trim(),
            organization: item.organization?.trim() || params.sourceName,
            type,
            mode,
            location: item.location?.trim() || (mode === "Online" || mode === "Remote" ? "Online" : "India"),
            deadline_text: deadlineText,
            deadline_iso: deadlineIso,
            eligibility: item.eligibility?.trim() || "Check official page for eligibility",
            stipend_or_prize: item.stipend_or_prize?.trim() || null,
            link,
            evidence: item.evidence?.trim() || "",
            keyword_matches: Array.isArray(item.keyword_matches)
              ? item.keyword_matches.map((k) => String(k).trim()).filter(Boolean)
              : [],
            fit_score: fitScore,
            why_it_fits:
              item.why_it_fits?.trim() ||
              `Matches your interest in ${params.keywords.slice(0, 2).join(" & ")}.`,
            source_name: params.sourceName,
            source_url: params.sourceUrl,
          };
        });
    } catch (err) {
      const mapped = mapGeminiError(err);
      if (mapped.status === 401 || mapped.status === 402) {
        throw mapped;
      }
      console.error(`[Step 5 - Extract] Failed for ${params.pageUrl}:`, mapped.message);
      return [];
    }
  });
}
