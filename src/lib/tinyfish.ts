import { createLimiter, sleep } from "./async-utils";

const TINYFISH_SEARCH_URL = "https://api.search.tinyfish.ai";
const TINYFISH_FETCH_URL = "https://api.fetch.tinyfish.ai";

const SEARCH_TIMEOUT_MS = 15_000;
const FETCH_TIMEOUT_MS = 150_000;
const RETRY_429_DELAY_MS = 3_000;
const MAX_FETCH_BATCH_SIZE = 10;
const FETCH_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

// Global concurrency limiter: max 4 parallel TinyFish calls across Search & Fetch
const tinyfishLimit = createLimiter(4);

export interface TinyFishSearchResult {
  position?: number;
  title: string;
  snippet: string;
  url: string;
  site_name?: string;
  date?: string;
}

export interface TinyFishSearchParams {
  query: string;
  location?: string;
  language?: string;
  after_date?: string;
  include_domains?: string[];
  exclude_domains?: string[];
}

export interface TinyFishFetchPage {
  url: string;
  final_url?: string;
  title?: string;
  text: string;
}

export interface TinyFishFetchError {
  url: string;
  error: string;
}

export interface TinyFishFetchResponse {
  results: TinyFishFetchPage[];
  errors: TinyFishFetchError[];
}

export class FriendlyApiError extends Error {
  status?: number;
  friendlyMessage: string;

  constructor(friendlyMessage: string, status?: number, detail?: string) {
    super(detail || friendlyMessage);
    this.name = "FriendlyApiError";
    this.status = status;
    this.friendlyMessage = friendlyMessage;
  }
}

export function mapTinyFishStatusError(status: number, provider = "TinyFish"): FriendlyApiError {
  if (status === 401 || status === 403) {
    return new FriendlyApiError("Your API key looks wrong", status, `${provider} HTTP ${status}`);
  }
  if (status === 429) {
    return new FriendlyApiError("Too many requests, wait a minute", status, `${provider} HTTP 429`);
  }
  if (status === 402) {
    return new FriendlyApiError("Daily free limit reached", status, `${provider} HTTP 402`);
  }
  return new FriendlyApiError(`Couldn't reach ${provider}`, status, `${provider} HTTP ${status}`);
}

function getTinyFishKey(): string {
  const key = process.env.TINYFISH_API_KEY?.trim();
  if (!key) {
    throw new FriendlyApiError("Your API key looks wrong", 401, "TINYFISH_API_KEY is missing");
  }
  return key;
}

interface CacheEntry {
  page: TinyFishFetchPage;
  expiresAt: number;
}

const fetchCache = new Map<string, CacheEntry>();
let hasLoggedFirstSearch = false;

function normalizeCacheKey(url: string): string {
  try {
    const parsed = new URL(url.trim());
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return url.trim();
  }
}

async function fetchWithRetryOn429(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const doRequest = async (): Promise<Response> => {
    try {
      return await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new FriendlyApiError("Couldn't reach TinyFish", undefined, msg);
    }
  };

  let res = await doRequest();
  if (res.status === 429) {
    console.warn(`[TinyFish] Received 429 for ${url}, retrying once after ${RETRY_429_DELAY_MS}ms...`);
    await sleep(RETRY_429_DELAY_MS);
    res = await doRequest();
  }
  return res;
}

export async function tinyfishSearch(
  params: TinyFishSearchParams
): Promise<TinyFishSearchResult[]> {
  const apiKey = getTinyFishKey();

  return tinyfishLimit(async () => {
    const searchUrl = new URL(TINYFISH_SEARCH_URL);
    searchUrl.searchParams.set("query", params.query);
    searchUrl.searchParams.set("location", params.location ?? "IN");
    searchUrl.searchParams.set("language", params.language ?? "en");

    if (params.after_date) {
      searchUrl.searchParams.set("after_date", params.after_date);
    }
    if (params.include_domains && params.include_domains.length > 0) {
      searchUrl.searchParams.set("include_domains", params.include_domains.join(","));
    }
    if (params.exclude_domains && params.exclude_domains.length > 0) {
      searchUrl.searchParams.set("exclude_domains", params.exclude_domains.join(","));
    }

    const res = await fetchWithRetryOn429(
      searchUrl.toString(),
      {
        method: "GET",
        headers: {
          "X-API-Key": apiKey,
        },
      },
      SEARCH_TIMEOUT_MS
    );

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      console.error(`[TinyFish Search] Error ${res.status}: ${body.slice(0, 300)}`);
      throw mapTinyFishStatusError(res.status, "TinyFish");
    }

    const data = await res.json();
    if (!hasLoggedFirstSearch) {
      hasLoggedFirstSearch = true;
      console.log("[TinyFish Search] Raw first response:", JSON.stringify(data).slice(0, 4000));
    }

    const results = Array.isArray(data?.results) ? (data.results as TinyFishSearchResult[]) : [];
    return results.filter((r) => Boolean(r?.url));
  });
}

export async function tinyfishFetchBatch(
  urls: string[],
  options?: { bypassCache?: boolean }
): Promise<TinyFishFetchResponse> {
  const apiKey = getTinyFishKey();
  const uniqueUrls = Array.from(new Set(urls.map((u) => u.trim()).filter(Boolean)));
  const now = Date.now();

  const results: TinyFishFetchPage[] = [];
  const errors: TinyFishFetchError[] = [];
  const urlsToFetch: string[] = [];

  for (const url of uniqueUrls) {
    const key = normalizeCacheKey(url);
    const cached = !options?.bypassCache ? fetchCache.get(key) : undefined;
    if (cached && cached.expiresAt > now) {
      results.push({ ...cached.page, url });
    } else {
      if (cached) fetchCache.delete(key);
      urlsToFetch.push(url);
    }
  }

  if (urlsToFetch.length === 0) {
    return { results, errors };
  }

  // Split into batches of max 10 URLs
  const batches: string[][] = [];
  for (let i = 0; i < urlsToFetch.length; i += MAX_FETCH_BATCH_SIZE) {
    batches.push(urlsToFetch.slice(i, i + MAX_FETCH_BATCH_SIZE));
  }

  const batchResponses = await Promise.all(
    batches.map((batch) =>
      tinyfishLimit(async (): Promise<TinyFishFetchResponse> => {
        const res = await fetchWithRetryOn429(
          TINYFISH_FETCH_URL,
          {
            method: "POST",
            headers: {
              "X-API-Key": apiKey,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              urls: batch,
              format: "markdown",
            }),
          },
          FETCH_TIMEOUT_MS
        );

        if (!res.ok) {
          const body = await res.text().catch(() => "");
          console.error(`[TinyFish Fetch] Error ${res.status}: ${body.slice(0, 300)}`);
          // Fatal auth / quota / rate-limit errors propagate cleanly
          if (res.status === 401 || res.status === 402 || res.status === 403 || res.status === 429) {
            throw mapTinyFishStatusError(res.status, "TinyFish");
          }
          return {
            results: [],
            errors: batch.map((u) => ({ url: u, error: `HTTP ${res.status}` })),
          };
        }

        const data = await res.json();
        const batchResults: TinyFishFetchPage[] = Array.isArray(data?.results)
          ? data.results.map((item: Partial<TinyFishFetchPage>) => ({
              url: item.url || "",
              final_url: item.final_url,
              title: item.title,
              text: typeof item.text === "string" ? item.text : "",
            }))
          : [];

        const batchErrors: TinyFishFetchError[] = Array.isArray(data?.errors)
          ? data.errors.map((errItem: Partial<TinyFishFetchError>) => ({
              url: errItem.url || "",
              error: errItem.error || "Unknown fetch error",
            }))
          : [];

        return { results: batchResults, errors: batchErrors };
      })
    )
  );

  for (const br of batchResponses) {
    for (const page of br.results) {
      if (!page.url) continue;
      results.push(page);
      fetchCache.set(normalizeCacheKey(page.url), {
        page,
        expiresAt: Date.now() + FETCH_CACHE_TTL_MS,
      });
    }
    for (const err of br.errors) {
      if (err.url) errors.push(err);
    }
  }

  return { results, errors };
}
