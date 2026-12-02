"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Clock,
  Moon,
  Radar,
  Search,
  Sparkles,
  Sun,
} from "lucide-react";
import { ALL_CATEGORIES, type OpportunityCategory } from "../../config/sources";
import {
  OpportunityCard,
  daysUntilDeadline,
} from "@/components/OpportunityCard";
import { ProgressTracker } from "@/components/ProgressTracker";
import { SourcesPanel } from "@/components/SourcesPanel";
import type {
  OpportunityItem,
  OpportunityType,
  PageProgressPill,
  PipelineStepId,
  RadarSSEEvent,
  SourceStatusReport,
  UnderstoodProfile,
} from "@/lib/types";

const EXAMPLES: Array<{
  label: string;
  lookingFor: string;
  profile: string;
  categories: OpportunityCategory[];
}> = [
  {
    label: "Paid AI/ML internship, 3rd year B.Tech",
    lookingFor: "Paid AI/ML or data science internship, remote or Bengaluru",
    profile:
      "3rd year B.Tech CSE student in Pune. Skills: Python, PyTorch, scikit-learn, NLP, FastAPI. Interested in applied machine learning and LLM engineering.",
    categories: ["Internships"],
  },
  {
    label: "Hackathons for beginners in web dev",
    lookingFor: "Beginner-friendly AI or full-stack web dev hackathons with prizes",
    profile:
      "2nd year BCA student in Delhi. Skills: React, Next.js, TypeScript, Tailwind CSS, Node.js. Looking to build projects and win first hackathon.",
    categories: ["Hackathons"],
  },
  {
    label: "Scholarships for engineering students",
    lookingFor: "Merit or need-based scholarships and research fellowships for engineering students",
    profile:
      "2nd year B.E. Electronics & Communication student in Chennai, 8.9 CGPA. Interested in embedded systems, robotics, and funded summer research.",
    categories: ["Scholarships", "Fellowships"],
  },
];

const ALL_OPPORTUNITY_TYPES: OpportunityType[] = [
  "Internship",
  "Hackathon",
  "Competition",
  "Scholarship",
  "Fellowship",
  "Open Source",
];

function getTodayIsoISTClient(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export default function HomePage() {
  const [theme, setTheme] = useState<"system" | "light" | "dark">("system");

  // Form state
  const [lookingFor, setLookingFor] = useState("");
  const [profile, setProfile] = useState("");
  const [selectedCategories, setSelectedCategories] = useState<OpportunityCategory[]>([]);

  // Pipeline SSE state
  const [isRunning, setIsRunning] = useState(false);
  const [currentStep, setCurrentStep] = useState<PipelineStepId | null>(null);
  const [completedSteps, setCompletedSteps] = useState<PipelineStepId[]>([]);
  const [statusMessage, setStatusMessage] = useState("");
  const [understood, setUnderstood] = useState<UnderstoodProfile | null>(null);
  const [pages, setPages] = useState<PageProgressPill[]>([]);
  const [searchSummary, setSearchSummary] = useState<{
    queriesRun: number;
    totalCandidates: number;
    triagedCount: number;
  } | null>(null);

  // Results state
  const [hasSearched, setHasSearched] = useState(false);
  const [opportunities, setOpportunities] = useState<OpportunityItem[]>([]);
  const [sourceReports, setSourceReports] = useState<SourceStatusReport[] | null>(null);
  const [stats, setStats] = useState<{
    pagesFetched: number;
    itemsExtracted: number;
    itemsDroppedExpired: number;
    totalReturned: number;
  } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Filter & Sort state
  const [typeFilter, setTypeFilter] = useState<OpportunityType | "All">("All");
  const [closingSoonOnly, setClosingSoonOnly] = useState(false);
  const [sortBy, setSortBy] = useState<"fit" | "deadline">("fit");

  const abortRef = useRef<AbortController | null>(null);
  const [todayIso, setTodayIso] = useState<string>("");

  useEffect(() => {
    const applyTheme = () => {
      const prefersDark =
        typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-color-scheme: dark)").matches;
      const shouldBeDark =
        theme === "dark" || (theme === "system" && Boolean(prefersDark));
      document.documentElement.classList.toggle("dark", shouldBeDark);
    };

    applyTheme();
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    media?.addEventListener?.("change", applyTheme);
    return () => media?.removeEventListener?.("change", applyTheme);
  }, [theme]);

  const toggleDarkMode = () => {
    const isCurrentlyDark = document.documentElement.classList.contains("dark");
    setTheme(isCurrentlyDark ? "light" : "dark");
  };

  const toggleCategory = (cat: OpportunityCategory) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const applyExample = (ex: (typeof EXAMPLES)[number]) => {
    setLookingFor(ex.lookingFor);
    setProfile(ex.profile);
    setSelectedCategories(ex.categories);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookingFor.trim()) {
      setErrorMessage("Please tell us what you are looking for first.");
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    // Reset state for new scan
    setTodayIso(getTodayIsoISTClient());
    setIsRunning(true);
    setHasSearched(false);
    setErrorMessage(null);
    setCurrentStep("understand");
    setCompletedSteps([]);
    setStatusMessage("Starting Opportunity Radar...");
    setUnderstood(null);
    setPages([]);
    setSearchSummary(null);
    setOpportunities([]);
    setStats(null);
    setTypeFilter("All");
    setClosingSoonOnly(false);

    const stepOrder: PipelineStepId[] = [
      "understand",
      "search",
      "fetch",
      "match",
      "done",
    ];

    try {
      const res = await fetch("/api/radar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lookingFor: lookingFor.trim(),
          profile: profile.trim(),
          categories: selectedCategories,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          throw new Error("Your API key looks wrong");
        }
        if (res.status === 429) {
          throw new Error("Too many requests, wait a minute");
        }
        if (res.status === 402) {
          throw new Error("Daily free limit reached");
        }
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.error || "Couldn't reach Opportunity Radar server.");
      }

      if (!res.body) {
        throw new Error("Live progress stream unavailable.");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() || "";

        for (const rawEvent of events) {
          const line = rawEvent
            .split("\n")
            .find((l) => l.startsWith("data: "));
          if (!line) continue;

          const jsonText = line.slice(6).trim();
          if (!jsonText) continue;

          const event = JSON.parse(jsonText) as RadarSSEEvent;

          if (event.type === "step") {
            setCurrentStep(event.step);
            setStatusMessage(event.message);
            const idx = stepOrder.indexOf(event.step);
            if (idx > 0) {
              setCompletedSteps(stepOrder.slice(0, idx));
            }
            if (event.step === "done") {
              setCompletedSteps(stepOrder);
            }
          } else if (event.type === "understood") {
            setUnderstood(event.understood);
          } else if (event.type === "search_summary") {
            setSearchSummary({
              queriesRun: event.queriesRun,
              totalCandidates: event.totalCandidates,
              triagedCount: event.triagedCount,
            });
          } else if (event.type === "page_status") {
            setPages((prev) => {
              const existingIdx = prev.findIndex((p) => p.url === event.page.url);
              if (existingIdx >= 0) {
                const copy = [...prev];
                copy[existingIdx] = event.page;
                return copy;
              }
              return [...prev, event.page];
            });
          } else if (event.type === "result") {
            setOpportunities(event.opportunities);
            setSourceReports(event.sources);
            setStats(event.stats);
            setHasSearched(true);
          } else if (event.type === "error") {
            setErrorMessage(event.message);
          }
        }
      }
    } catch (err) {
      if ((err as Error)?.name === "AbortError") return;
      const message =
        err instanceof Error && err.message
          ? err.message
          : "Couldn't reach TinyFish";
      setErrorMessage(message);
    } finally {
      setIsRunning(false);
    }
  };

  const filteredOpportunities = useMemo(() => {
    let list = [...opportunities];

    if (typeFilter !== "All") {
      list = list.filter((item) => item.type === typeFilter);
    }

    if (closingSoonOnly) {
      list = list.filter((item) => {
        const d = daysUntilDeadline(item.deadline_iso, todayIso);
        return d !== null && d >= 0 && d <= 14;
      });
    }

    list.sort((a, b) => {
      if (sortBy === "deadline") {
        if (a.deadline_iso && b.deadline_iso) {
          const cmp = a.deadline_iso.localeCompare(b.deadline_iso);
          if (cmp !== 0) return cmp;
        }
        if (a.deadline_iso && !b.deadline_iso) return -1;
        if (!a.deadline_iso && b.deadline_iso) return 1;
        return b.fit_score - a.fit_score;
      }
      // Best match
      if (b.fit_score !== a.fit_score) return b.fit_score - a.fit_score;
      if (a.deadline_iso && b.deadline_iso) {
        return a.deadline_iso.localeCompare(b.deadline_iso);
      }
      if (a.deadline_iso && !b.deadline_iso) return -1;
      if (!a.deadline_iso && b.deadline_iso) return 1;
      return 0;
    });

    return list;
  }, [opportunities, typeFilter, closingSoonOnly, sortBy, todayIso]);

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Navbar */}
      <header className="sticky top-0 z-20 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/80 dark:bg-slate-950/80 backdrop-blur-md">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
              <Radar className="h-4 w-4" />
            </div>
            <span className="font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Opportunity Radar
            </span>
          </div>

          <button
            type="button"
            onClick={toggleDarkMode}
            aria-label="Toggle dark mode"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {theme === "dark" ? (
              <Sun className="h-4 w-4" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
          </button>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-6xl px-4 sm:px-6 py-8 sm:py-10 space-y-8">
        {/* Hero Section */}
        <section className="text-center max-w-2xl mx-auto space-y-3">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 dark:border-indigo-800/80 bg-indigo-50 dark:bg-indigo-950/60 px-3 py-1 text-xs font-medium text-indigo-700 dark:text-indigo-300">
            <Sparkles className="h-3.5 w-3.5" />
            <span>Verified live deadlines · Zero expired listings</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Opportunity Radar
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400">
            Live opportunities from 20 trusted sources, matched to you
          </p>
        </section>

        {/* Search & Profile Form */}
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-7 shadow-sm">
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="space-y-2">
                <label
                  htmlFor="lookingFor"
                  className="block text-sm font-semibold text-slate-800 dark:text-slate-200"
                >
                  What are you looking for?
                </label>
                <textarea
                  id="lookingFor"
                  rows={3}
                  value={lookingFor}
                  onChange={(e) => setLookingFor(e.target.value)}
                  placeholder='e.g. "paid ML internship, remote, or AI hackathons"'
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="profile"
                  className="block text-sm font-semibold text-slate-800 dark:text-slate-200"
                >
                  About you
                </label>
                <textarea
                  id="profile"
                  rows={3}
                  value={profile}
                  onChange={(e) => setProfile(e.target.value)}
                  placeholder="Course, year, college/city, skills, interests (e.g. 3rd year B.Tech CSE in Bengaluru, Python, React, ML)"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
            </div>

            {/* Category Chips */}
            <div className="space-y-2">
              <span className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Categories
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedCategories([])}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-medium border transition-colors ${
                    selectedCategories.length === 0
                      ? "border-indigo-600 bg-indigo-600 text-white"
                      : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:border-indigo-300"
                  }`}
                >
                  All
                </button>
                {ALL_CATEGORIES.map((cat) => {
                  const active = selectedCategories.includes(cat);
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => toggleCategory(cat)}
                      className={`rounded-full px-3.5 py-1.5 text-xs font-medium border transition-colors ${
                        active
                          ? "border-indigo-600 bg-indigo-600 text-white"
                          : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:border-indigo-300"
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Examples + Submit */}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Try an example:
                </span>
                {EXAMPLES.map((ex) => (
                  <button
                    key={ex.label}
                    type="button"
                    onClick={() => applyExample(ex)}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:border-indigo-300 dark:hover:border-indigo-700 px-2.5 py-1 text-xs text-slate-700 dark:text-slate-300 transition-colors"
                  >
                    {ex.label}
                  </button>
                ))}
              </div>

              <button
                type="submit"
                disabled={isRunning}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 disabled:opacity-60 disabled:cursor-not-allowed px-6 py-3 text-sm font-semibold text-white shadow-sm transition-colors shrink-0"
              >
                <Search className="h-4 w-4" />
                <span>{isRunning ? "Scanning live web..." : "Find opportunities"}</span>
              </button>
            </div>
          </form>
        </section>

        {/* Friendly Error Banner */}
        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-2xl border border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/40 p-4 text-sm text-rose-800 dark:text-rose-200"
          >
            <AlertCircle className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />
            <div>
              <p className="font-semibold">Unable to complete search</p>
              <p className="text-xs mt-0.5 opacity-90">{errorMessage}</p>
            </div>
          </div>
        )}

        {/* Live Progress Tracker */}
        <ProgressTracker
          isRunning={isRunning}
          currentStep={currentStep}
          completedSteps={completedSteps}
          statusMessage={statusMessage}
          understood={understood}
          pages={pages}
          searchSummary={searchSummary}
        />

        {/* Results Section */}
        {hasSearched && (
          <section className="space-y-5">
            {/* Filters & Sort */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setTypeFilter("All")}
                  className={`rounded-full px-3 py-1 text-xs font-medium border transition-colors ${
                    typeFilter === "All"
                      ? "border-indigo-600 bg-indigo-600 text-white"
                      : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-indigo-300"
                  }`}
                >
                  All ({opportunities.length})
                </button>
                {ALL_OPPORTUNITY_TYPES.map((t) => {
                  const count = opportunities.filter((o) => o.type === t).length;
                  if (count === 0) return null;
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTypeFilter(t)}
                      className={`rounded-full px-3 py-1 text-xs font-medium border transition-colors ${
                        typeFilter === t
                          ? "border-indigo-600 bg-indigo-600 text-white"
                          : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-indigo-300"
                      }`}
                    >
                      {t} ({count})
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setClosingSoonOnly((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium border transition-colors ${
                    closingSoonOnly
                      ? "border-rose-500 bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-700"
                      : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-300"
                  }`}
                >
                  <Clock className="h-3.5 w-3.5" />
                  <span>Closing soon</span>
                </button>

                <div className="flex items-center gap-1.5 text-xs">
                  <span className="text-slate-500 dark:text-slate-400">Sort:</span>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as "fit" | "deadline")}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:border-indigo-500"
                  >
                    <option value="fit">Best match</option>
                    <option value="deadline">Deadline</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Stats line */}
            {stats && (
              <p className="text-xs text-slate-500 dark:text-slate-400 px-1">
                Showing {filteredOpportunities.length} live{" "}
                {filteredOpportunities.length === 1 ? "opportunity" : "opportunities"}
                {stats.itemsDroppedExpired > 0
                  ? ` (${stats.itemsDroppedExpired} expired items automatically filtered out)`
                  : ""}
                .
              </p>
            )}

            {/* Results Grid or Friendly Empty State */}
            {filteredOpportunities.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {filteredOpportunities.map((item) => (
                  <OpportunityCard key={item.id} item={item} todayIso={todayIso} />
                ))}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center space-y-2">
                <p className="text-base font-semibold text-slate-800 dark:text-slate-200">
                  No currently open opportunities matched these filters
                </p>
                <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  {opportunities.length > 0
                    ? "Try turning off 'Closing soon' or selecting 'All' types above."
                    : "Try broadening your search terms, selecting 'All' categories, or removing location constraints. Expired listings are never shown."}
                </p>
              </div>
            )}
          </section>
        )}

        {/* Collapsible Sources Panel */}
        <SourcesPanel reports={sourceReports} />
      </main>
    </div>
  );
}
