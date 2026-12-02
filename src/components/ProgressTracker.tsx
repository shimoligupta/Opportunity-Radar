"use client";

import {
  Check,
  Loader2,
  Sparkles,
  Globe,
  FileSearch,
  ListChecks,
} from "lucide-react";
import type {
  PageProgressPill,
  PipelineStepId,
  UnderstoodProfile,
} from "@/lib/types";

interface ProgressTrackerProps {
  isRunning: boolean;
  currentStep: PipelineStepId | null;
  completedSteps: PipelineStepId[];
  statusMessage: string;
  understood: UnderstoodProfile | null;
  pages: PageProgressPill[];
  searchSummary: {
    queriesRun: number;
    totalCandidates: number;
    triagedCount: number;
  } | null;
}

const STEPS: Array<{
  id: PipelineStepId;
  label: string;
  icon: typeof Sparkles;
}> = [
  { id: "understand", label: "Understanding you", icon: Sparkles },
  { id: "search", label: "Searching trusted sites", icon: Globe },
  { id: "fetch", label: "Reading pages", icon: FileSearch },
  { id: "match", label: "Matching", icon: ListChecks },
  { id: "done", label: "Done", icon: Check },
];

export function ProgressTracker({
  isRunning,
  currentStep,
  completedSteps,
  statusMessage,
  understood,
  pages,
  searchSummary,
}: ProgressTrackerProps) {
  if (!currentStep && !understood && pages.length === 0) {
    return null;
  }

  return (
    <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-sm space-y-5">
      {/* Stepper */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200 flex items-center gap-2">
            {isRunning && (
              <Loader2 className="h-4 w-4 animate-spin text-indigo-600 dark:text-indigo-400" />
            )}
            <span>{statusMessage || "Scanning live opportunities..."}</span>
          </p>
          {searchSummary && (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {searchSummary.queriesRun} searches · {searchSummary.totalCandidates} links found ·{" "}
              {searchSummary.triagedCount} high-signal pages selected
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {STEPS.map((step, idx) => {
            const isDone =
              completedSteps.includes(step.id) ||
              (currentStep === "done" && step.id === "done");
            const isActive = currentStep === step.id && !isDone;
            const Icon = step.icon;

            return (
              <div
                key={step.id}
                className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium border transition-colors ${
                  isDone
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
                    : isActive
                    ? "border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300"
                    : "border-slate-200 bg-slate-50 text-slate-400 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-500"
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] ${
                    isDone
                      ? "bg-emerald-600 text-white"
                      : isActive
                      ? "bg-indigo-600 text-white"
                      : "bg-slate-200 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                  }`}
                >
                  {isDone ? (
                    <Check className="h-3 w-3" />
                  ) : isActive ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    idx + 1
                  )}
                </span>
                <span className="truncate flex items-center gap-1">
                  <Icon className="h-3 w-3 shrink-0 hidden md:inline" />
                  <span className="truncate">{step.label}</span>
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Extracted Keywords */}
      {understood && (
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              What the AI understood
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Level: <strong className="text-slate-700 dark:text-slate-200">{understood.level}</strong>
              {" · "}
              Location:{" "}
              <strong className="text-slate-700 dark:text-slate-200">
                {understood.location_preference}
              </strong>
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {understood.keywords.map((kw) => (
              <span
                key={kw}
                className="inline-flex items-center rounded-full bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/80 dark:border-indigo-800/70 px-2.5 py-0.5 text-xs font-medium text-indigo-700 dark:text-indigo-300"
              >
                {kw}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Pages being read pills */}
      {pages.length > 0 && (
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
            Pages scanned ({pages.length})
          </span>
          <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto pr-1">
            {pages.map((p) => {
              const dotClass =
                p.status === "ok" || p.status === "matched"
                  ? "bg-emerald-500"
                  : p.status === "thin"
                  ? "bg-amber-500"
                  : p.status === "failed"
                  ? "bg-rose-500"
                  : "bg-indigo-500 animate-pulse";

              return (
                <span
                  key={p.url}
                  title={p.url}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300"
                >
                  <span className={`h-2 w-2 rounded-full ${dotClass}`} />
                  <span className="truncate max-w-[160px]">{p.label}</span>
                  {typeof p.found === "number" && p.found > 0 && (
                    <span className="rounded bg-emerald-100 dark:bg-emerald-900/60 px-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                      +{p.found}
                    </span>
                  )}
                </span>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
