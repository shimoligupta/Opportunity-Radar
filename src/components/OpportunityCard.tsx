"use client";

import {
  CalendarClock,
  ExternalLink,
  MapPin,
  Wallet,
  GraduationCap,
} from "lucide-react";
import type { OpportunityItem, OpportunityType } from "@/lib/types";

interface OpportunityCardProps {
  item: OpportunityItem;
  todayIso: string;
}

const TYPE_STYLES: Record<OpportunityType, string> = {
  Internship:
    "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800/70",
  Hackathon:
    "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800/70",
  Competition:
    "bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800/70",
  Scholarship:
    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70",
  Fellowship:
    "bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800/70",
  "Open Source":
    "bg-pink-50 text-pink-700 border-pink-200 dark:bg-pink-950/60 dark:text-pink-300 dark:border-pink-800/70",
};

export function daysUntilDeadline(deadlineIso: string | null, todayIso: string): number | null {
  if (!deadlineIso) return null;
  const start = new Date(`${todayIso}T00:00:00Z`).getTime();
  const end = new Date(`${deadlineIso}T00:00:00Z`).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  return Math.round((end - start) / (1000 * 60 * 60 * 24));
}

export function OpportunityCard({ item, todayIso }: OpportunityCardProps) {
  const daysLeft = daysUntilDeadline(item.deadline_iso, todayIso);
  const isUrgent = daysLeft !== null && daysLeft >= 0 && daysLeft <= 7;

  const fitRingClass =
    item.fit_score >= 8
      ? "border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
      : item.fit_score >= 5
      ? "border-amber-500 bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
      : "border-slate-300 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300";

  return (
    <article className="flex flex-col justify-between rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm hover:shadow-md hover:border-indigo-200 dark:hover:border-indigo-800/80 transition-all">
      <div className="space-y-3.5">
        {/* Top row: Type badge + Fit Score circle */}
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${TYPE_STYLES[item.type]}`}
            >
              {item.type}
            </span>
            <h3 className="text-base font-semibold leading-snug text-slate-900 dark:text-slate-100">
              {item.title}
            </h3>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {item.organization}
            </p>
          </div>

          <div
            title={`Fit score: ${item.fit_score}/10`}
            className={`flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-full border-2 ${fitRingClass}`}
          >
            <span className="text-sm font-bold leading-none">{item.fit_score}</span>
            <span className="text-[9px] font-medium opacity-75">/10</span>
          </div>
        </div>

        {/* Metadata pills */}
        <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
          <div className="flex items-center gap-2">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span className="truncate">
              {item.mode}
              {item.location ? ` · ${item.location}` : ""}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <CalendarClock
              className={`h-3.5 w-3.5 shrink-0 ${
                isUrgent
                  ? "text-rose-500"
                  : item.deadline_iso
                  ? "text-slate-400"
                  : "text-slate-400"
              }`}
            />
            {item.deadline_iso ? (
              <span
                className={
                  isUrgent
                    ? "font-semibold text-rose-600 dark:text-rose-400"
                    : "text-slate-700 dark:text-slate-200"
                }
              >
                {item.deadline_text}
                {daysLeft !== null && daysLeft >= 0
                  ? daysLeft === 0
                    ? " (Closes today)"
                    : ` (${daysLeft}d left)`
                  : ""}
              </span>
            ) : (
              <span className="text-slate-400 dark:text-slate-500">
                Deadline not listed - check link
              </span>
            )}
          </div>

          {item.stipend_or_prize && (
            <div className="flex items-center gap-2">
              <Wallet className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
              <span className="font-medium text-emerald-700 dark:text-emerald-400">
                {item.stipend_or_prize}
              </span>
            </div>
          )}

          <div className="flex items-start gap-2">
            <GraduationCap className="h-3.5 w-3.5 shrink-0 mt-0.5 text-slate-400" />
            <span className="text-slate-600 dark:text-slate-300 line-clamp-2">
              {item.eligibility}
            </span>
          </div>
        </div>

        {/* Why it fits */}
        <p className="text-xs italic text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/50 rounded-xl p-3 border border-slate-100 dark:border-slate-800">
          {item.why_it_fits}
        </p>

        {/* Keyword matches */}
        {item.keyword_matches.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {item.keyword_matches.slice(0, 5).map((kw) => (
              <span
                key={kw}
                className="rounded-md bg-indigo-50/80 dark:bg-indigo-950/50 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:text-indigo-300"
              >
                {kw}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
        <span className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
          via {item.source_name}
        </span>
        <a
          href={item.link}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors shrink-0"
        >
          <span>Apply / View</span>
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>
    </article>
  );
}
