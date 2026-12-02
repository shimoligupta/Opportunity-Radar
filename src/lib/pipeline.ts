import {
  ALL_CATEGORIES,
  TRUSTED_SOURCES,
  type OpportunityCategory,
  type TrustedSource,
} from "../../config/sources";
import {
  extractOpportunitiesFromPage,
  triageSearchResults,
  understandUserQuery,
} from "./gemini";
import {
  FriendlyApiError,
  tinyfishFetchBatch,
  tinyfishSearch,
  type TinyFishFetchPage,
  type TinyFishSearchResult,
} from "./tinyfish";
import type {
  OpportunityItem,
  RadarRequestInput,
  RadarSSEEvent,
  SourceStatusReport,
} from "./types";

const OPEN_WEB_EXCLUDED_DOMAINS = [
  "instagram.com",
  "facebook.com",
  "x.com",
  "twitter.com",
  "linkedin.com",
  "youtube.com",
  "reddit.com",
  "pinterest.com",
  "quora.com",
  "medium.com",
];

function getTodayIsoIST(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function getDaysAgoIsoIST(days: number): string {
  const d = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

function normalizeUrlForDedupe(rawUrl: string): string {
  try {
    const u = new URL(rawUrl.trim());
    u.hash = "";
    if (u.pathname.length > 1 && u.pathname.endsWith("/")) {
      u.pathname = u.pathname.slice(0, -1);
    }
    return u.toString().toLowerCase();
  } catch {
    return rawUrl.trim().toLowerCase();
  }
}

function getHostname(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

function toKeywordSlug(keyword: string): string {
  return keyword
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function findMatchingSource(
  pageUrl: string,
  sources: TrustedSource[]
): TrustedSource | undefined {
  const host = getHostname(pageUrl);
  return sources.find(
    (s) =>
      s.url === pageUrl ||
      host === s.domain.replace(/^www\./, "").toLowerCase() ||
      host.endsWith(`.${s.domain.replace(/^www\./, "").toLowerCase()}`)
  );
}

function formatPageLabel(url: string, source?: TrustedSource): string {
  if (source) {
    if (url === source.url) return source.name;
    try {
      const path = new URL(url).pathname;
      const slug = path.split("/").filter(Boolean).pop();
      return slug ? `${source.name}: ${slug.slice(0, 24)}` : source.name;
    } catch {
      return source.name;
    }
  }
  const host = getHostname(url);
  return host || url.slice(0, 30);
}

function normalizeTextKey(val: string): string {
  return val
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function infoRichnessScore(item: OpportunityItem): number {
  let score = item.fit_score;
  if (item.deadline_iso) score += 5;
  if (item.stipend_or_prize) score += 3;
  if (item.evidence) score += Math.min(3, item.evidence.length / 40);
  if (item.eligibility && !item.eligibility.startsWith("Check official")) score += 2;
  score += Math.min(3, item.keyword_matches.length);
  return score;
}

export async function runOpportunityRadarPipeline(
  input: RadarRequestInput,
  emit: (event: RadarSSEEvent) => void
): Promise<void> {
  const todayIso = getTodayIsoIST();
  const afterDateIso = getDaysAgoIsoIST(60);

  const validSelectedCategories: OpportunityCategory[] = (input.categories || []).filter(
    (c): c is OpportunityCategory => (ALL_CATEGORIES as string[]).includes(c)
  );

  // =========================================================================
  // STEP 1 - UNDERSTAND (Gemini)
  // =========================================================================
  emit({
    type: "step",
    step: "understand",
    message: "Understanding your goals and profile...",
  });

  const understood = await understandUserQuery({
    lookingFor: input.lookingFor,
    profile: input.profile,
    selectedCategories: validSelectedCategories,
    todayIso,
  });

  console.log("[Step 1 - Understand] Categories:", understood.categories);
  console.log("[Step 1 - Understand] Keywords:", understood.keywords);
  console.log("[Step 1 - Understand] Queries generated:", understood.search_queries);

  emit({ type: "understood", understood });

  const activeCategories =
    validSelectedCategories.length > 0
      ? validSelectedCategories
      : understood.categories;

  const activeSources = TRUSTED_SOURCES.filter((s) =>
    activeCategories.includes(s.category)
  );
  const trustedDomains = Array.from(new Set(activeSources.map((s) => s.domain)));

  // =========================================================================
  // STEP 2 - GATHER (run A and B in parallel)
  // =========================================================================
  emit({
    type: "step",
    step: "search",
    message: `Searching ${activeSources.length} trusted sites and the live web...`,
  });

  // Prepare Part B URLs (listing pages + top 2 Internshala keyword URLs)
  const listingUrls = activeSources.map((s) => s.url);
  const internshalaKeywordUrls: string[] = [];
  if (activeCategories.includes("Internships")) {
    for (const kw of understood.keywords.slice(0, 2)) {
      const slug = toKeywordSlug(kw);
      if (slug) {
        internshalaKeywordUrls.push(
          `https://internshala.com/internships/${slug}-internship/`
        );
      }
    }
  }
  const internshalaKeywordSet = new Set(internshalaKeywordUrls);

  const partBUrls = Array.from(new Set([...listingUrls, ...internshalaKeywordUrls]));

  const fetchedPagesMap = new Map<string, TinyFishFetchPage>();
  const failedUrlsSet = new Set<string>();

  const fetchBatchAndEmit = async (batch: string[]) => {
    for (const url of batch) {
      const src = findMatchingSource(url, TRUSTED_SOURCES);
      emit({
        type: "page_status",
        page: {
          url,
          label: formatPageLabel(url, src),
          status: "fetching",
        },
      });
    }

    const { results, errors } = await tinyfishFetchBatch(batch);
    const returnedSet = new Set<string>();

    for (const page of results) {
      returnedSet.add(page.url);
      const chars = page.text.trim().length;
      const src = findMatchingSource(page.url, TRUSTED_SOURCES);
      const status = chars >= 500 ? "ok" : "thin";

      console.log(`[Step 4 - Fetch] ${page.url} | status=${status} | chars=${chars}`);
      fetchedPagesMap.set(page.url, page);

      emit({
        type: "page_status",
        page: {
          url: page.url,
          label: formatPageLabel(page.url, src),
          status,
          chars,
        },
      });
    }

    for (const err of errors) {
      returnedSet.add(err.url);
      failedUrlsSet.add(err.url);
      const src = findMatchingSource(err.url, TRUSTED_SOURCES);
      console.warn(`[Step 4 - Fetch] Failed ${err.url}: ${err.error}`);
      emit({
        type: "page_status",
        page: {
          url: err.url,
          label: formatPageLabel(err.url, src),
          status: "failed",
          chars: 0,
        },
      });
    }

    for (const url of batch) {
      if (!returnedSet.has(url)) {
        failedUrlsSet.add(url);
        const src = findMatchingSource(url, TRUSTED_SOURCES);
        emit({
          type: "page_status",
          page: {
            url,
            label: formatPageLabel(url, src),
            status: "failed",
            chars: 0,
          },
        });
      }
    }
  };

  // Start Part B batches immediately in parallel with Part A searches
  const partBBatches: string[][] = [];
  for (let i = 0; i < partBUrls.length; i += 10) {
    partBBatches.push(partBUrls.slice(i, i + 10));
  }
  const partBFetchPromise = Promise.all(partBBatches.map(fetchBatchAndEmit));

  // Part A: Keyword searches (5 trusted + 1 open-web)
  const searchPromises: Array<Promise<TinyFishSearchResult[]>> = [
    ...understood.search_queries.map((query) =>
      tinyfishSearch({
        query,
        location: "IN",
        language: "en",
        after_date: afterDateIso,
        include_domains: trustedDomains,
      }).catch((err) => {
        if (
          err instanceof FriendlyApiError &&
          (err.status === 401 || err.status === 402 || err.status === 403 || err.status === 429)
        ) {
          throw err;
        }
        console.warn(`[Step 2A - Search] Query failed ("${query}"):`, err);
        return [];
      })
    ),
    tinyfishSearch({
      query: understood.search_queries[0] || input.lookingFor,
      location: "IN",
      language: "en",
      after_date: afterDateIso,
      exclude_domains: OPEN_WEB_EXCLUDED_DOMAINS,
    }).catch((err) => {
      if (
        err instanceof FriendlyApiError &&
        (err.status === 401 || err.status === 402 || err.status === 403 || err.status === 429)
      ) {
        throw err;
      }
      console.warn("[Step 2A - Open Web Search] Failed:", err);
      return [];
    }),
  ];

  const searchResultArrays = await Promise.all(searchPromises);

  // Merge, dedupe by URL, max 3 URLs per domain
  const seenSearchUrls = new Set<string>();
  const domainCounts = new Map<string, number>();
  const mergedSearchResults: TinyFishSearchResult[] = [];

  for (const list of searchResultArrays) {
    for (const item of list) {
      const normUrl = normalizeUrlForDedupe(item.url);
      if (!normUrl || seenSearchUrls.has(normUrl)) continue;
      const host = getHostname(item.url);
      const count = domainCounts.get(host) || 0;
      if (count >= 3) continue;

      seenSearchUrls.add(normUrl);
      domainCounts.set(host, count + 1);
      mergedSearchResults.push(item);
    }
  }

  console.log(
    `[Step 2A - Gather] Ran ${searchPromises.length} searches, merged ${mergedSearchResults.length} unique candidate URLs.`
  );

  // =========================================================================
  // STEP 3 - TRIAGE SEARCH RESULTS (Gemini)
  // =========================================================================
  const triaged = await triageSearchResults({
    results: mergedSearchResults,
    keywords: understood.keywords,
    lookingFor: input.lookingFor,
    todayIso,
  });

  console.log("[Step 3 - Triage] Selected URLs and reasons:");
  for (const t of triaged) {
    console.log(`  - ${t.url} => ${t.reason}`);
  }

  emit({
    type: "search_summary",
    queriesRun: searchPromises.length,
    totalCandidates: mergedSearchResults.length,
    triagedCount: triaged.length,
  });

  // =========================================================================
  // STEP 4 - FETCH (wait for Part B listing fetches + fetch triaged URLs)
  // =========================================================================
  emit({
    type: "step",
    step: "fetch",
    message: "Reading live listing and opportunity pages...",
  });

  const partBNormSet = new Set(partBUrls.map(normalizeUrlForDedupe));
  const triagedToFetch = triaged
    .map((t) => t.url)
    .filter((u) => !partBNormSet.has(normalizeUrlForDedupe(u)));

  const triagedBatches: string[][] = [];
  for (let i = 0; i < triagedToFetch.length; i += 10) {
    triagedBatches.push(triagedToFetch.slice(i, i + 10));
  }

  await Promise.all([
    partBFetchPromise,
    ...triagedBatches.map(fetchBatchAndEmit),
  ]);

  const allUrlsOrdered: string[] = [];
  const seenOrdered = new Set<string>();
  for (const u of [...partBUrls, ...triagedToFetch]) {
    const norm = normalizeUrlForDedupe(u);
    if (!seenOrdered.has(norm)) {
      seenOrdered.add(norm);
      allUrlsOrdered.push(u);
    }
  }

  const pagesToExtract: Array<{
    page: TinyFishFetchPage;
    sourceName: string;
    sourceUrl: string;
  }> = [];

  for (const url of allUrlsOrdered) {
    const page = fetchedPagesMap.get(url);
    if (!page) continue;
    const chars = page.text.trim().length;

    if (internshalaKeywordSet.has(url) && chars < 500) {
      console.log(
        `[Step 4 - Fetch] Ignoring thin Internshala keyword URL: ${url} (${chars} chars)`
      );
      continue;
    }

    if (chars < 200) continue;

    const matchedSource = findMatchingSource(url, TRUSTED_SOURCES);
    const sourceName = matchedSource?.name || getHostname(url) || "Web Search";
    const sourceUrl = matchedSource?.url || url;

    pagesToExtract.push({ page, sourceName, sourceUrl });
  }

  // =========================================================================
  // STEP 5 - EXTRACT AND MATCH (Gemini, max 4 parallel)
  // =========================================================================
  emit({
    type: "step",
    step: "match",
    message: `Extracting and matching opportunities from ${pagesToExtract.length} pages...`,
  });

  const extractedPerPage = await Promise.all(
    pagesToExtract.map(async ({ page, sourceName, sourceUrl }) => {
      const matchedSource = findMatchingSource(page.url, TRUSTED_SOURCES);
      emit({
        type: "page_status",
        page: {
          url: page.url,
          label: formatPageLabel(page.url, matchedSource),
          status: "matching",
          chars: page.text.trim().length,
        },
      });

      const items = await extractOpportunitiesFromPage({
        text: page.text,
        pageUrl: page.final_url || page.url,
        sourceName,
        sourceUrl,
        todayIso,
        keywords: understood.keywords,
        profile: input.profile,
        lookingFor: input.lookingFor,
      });

      console.log(
        `[Step 5 - Extract] ${page.url} (${sourceName}) => extracted ${items.length} items`
      );

      emit({
        type: "page_status",
        page: {
          url: page.url,
          label: formatPageLabel(page.url, matchedSource),
          status: "matched",
          chars: page.text.trim().length,
          found: items.length,
        },
      });

      return items;
    })
  );

  const allExtracted = extractedPerPage.flat();

  // =========================================================================
  // STEP 6 - VALIDATE AND RANK (in code, not AI)
  // =========================================================================
  let droppedExpired = 0;
  const activeItems: OpportunityItem[] = [];

  for (const item of allExtracted) {
    if (item.deadline_iso && item.deadline_iso < todayIso) {
      droppedExpired++;
      continue;
    }
    if (!item.deadline_iso) {
      item.deadline_text = "Deadline not listed - check link";
    }
    activeItems.push(item);
  }

  console.log(
    `[Step 6 - Validate] Extracted ${allExtracted.length} total, dropped ${droppedExpired} expired (before ${todayIso}), ${activeItems.length} remaining.`
  );

  // Dedupe by normalized title + organization (keep the one with more info)
  const dedupedMap = new Map<string, OpportunityItem>();
  for (const item of activeItems) {
    const key = `${normalizeTextKey(item.title)}::${normalizeTextKey(item.organization)}`;
    const existing = dedupedMap.get(key);
    if (!existing) {
      dedupedMap.set(key, item);
    } else if (infoRichnessScore(item) > infoRichnessScore(existing)) {
      dedupedMap.set(key, item);
    }
  }

  const ranked = Array.from(dedupedMap.values())
    .sort((a, b) => {
      if (b.fit_score !== a.fit_score) return b.fit_score - a.fit_score;
      if (a.deadline_iso && b.deadline_iso) {
        return a.deadline_iso.localeCompare(b.deadline_iso);
      }
      if (a.deadline_iso && !b.deadline_iso) return -1;
      if (!a.deadline_iso && b.deadline_iso) return 1;
      return 0;
    })
    .slice(0, 30);

  const activeSourceSet = new Set(activeSources.map((s) => s.name));
  const countsBySource = new Map<string, number>();
  for (const item of ranked) {
    countsBySource.set(
      item.source_name,
      (countsBySource.get(item.source_name) || 0) + 1
    );
  }

  const sourceReports: SourceStatusReport[] = TRUSTED_SOURCES.map((src) => {
    if (!activeSourceSet.has(src.name)) {
      return {
        ...src,
        status: "unused",
        chars: 0,
        opportunitiesFound: 0,
      };
    }

    const page = fetchedPagesMap.get(src.url);
    const chars = page ? page.text.trim().length : 0;
    const failed = failedUrlsSet.has(src.url) || !page;

    const status = failed ? "failed" : chars >= 500 ? "ok" : "thin";
    return {
      ...src,
      status,
      chars,
      opportunitiesFound: countsBySource.get(src.name) || 0,
    };
  });

  emit({ type: "step", step: "done", message: "Done" });
  emit({
    type: "result",
    opportunities: ranked,
    sources: sourceReports,
    stats: {
      pagesFetched: fetchedPagesMap.size,
      itemsExtracted: allExtracted.length,
      itemsDroppedExpired: droppedExpired,
      totalReturned: ranked.length,
    },
  });
}
