"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, Database, ExternalLink } from "lucide-react";
import { TRUSTED_SOURCES } from "../../config/sources";
import type { SourceStatusReport } from "@/lib/types";

interface SourcesPanelProps {
  reports: SourceStatusReport[] | null;
}

export function SourcesPanel({ reports }: SourcesPanelProps) {
  const [open, setOpen] = useState(false);

  const items: SourceStatusReport[] =
    reports ||
    TRUSTED_SOURCES.map((s) => ({
      ...s,
      status: "unused",
      chars: 0,
      opportunitiesFound: 0,
    }));

  const okCount = items.filter((i) => i.status === "ok").length;
  const thinCount = items.filter((i) => i.status === "thin").length;
  const failedCount = items.filter((i) => i.status === "failed").length;

  return (
    <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-3 px-5 py-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <Database className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Sources ({items.length})
          </span>
          {reports && (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {okCount} ok · {thinCount} thin · {failedCount} failed
            </span>
          )}
        </div>
        {open ? (
          <ChevronUp className="h-4 w-4 text-slate-400" />
        ) : (
          <ChevronDown className="h-4 w-4 text-slate-400" />
        )}
      </button>

      {open && (
        <div className="border-t border-slate-100 dark:border-slate-800 p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> OK (≥500 chars)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Thin (&lt;500 chars)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Failed
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-slate-300 dark:bg-slate-600" /> Not used for this search
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {items.map((src) => {
              const dotClass =
                src.status === "ok"
                  ? "bg-emerald-500"
                  : src.status === "thin"
                  ? "bg-amber-500"
                  : src.status === "failed"
                  ? "bg-rose-500"
                  : "bg-slate-300 dark:bg-slate-600";

              return (
                <div
                  key={src.name}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 px-3 py-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`h-2.5 w-2.5 shrink-0 rounded-full ${dotClass}`}
                      title={`Status: ${src.status}`}
                    />
                    <div className="min-w-0">
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-medium text-slate-800 dark:text-slate-200 hover:text-indigo-600 dark:hover:text-indigo-400 inline-flex items-center gap-1 truncate max-w-full"
                      >
                        <span className="truncate">{src.name}</span>
                        <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-60" />
                      </a>
                      <p className="text-[11px] text-slate-400 dark:text-slate-500">
                        {src.category}
                        {src.jsHeavy ? " · JS-heavy" : ""}
                      </p>
                    </div>
                  </div>

                  <span className="shrink-0 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    {src.opportunitiesFound}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
