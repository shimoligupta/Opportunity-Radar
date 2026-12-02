import type { OpportunityCategory } from "../../config/sources";

export type OpportunityType =
  | "Internship"
  | "Hackathon"
  | "Competition"
  | "Scholarship"
  | "Fellowship"
  | "Open Source";

export type OpportunityMode =
  | "Online"
  | "In-person"
  | "Hybrid"
  | "Remote"
  | "Unknown";

export interface RadarRequestInput {
  lookingFor: string;
  profile: string;
  categories?: OpportunityCategory[];
}

export interface UnderstoodProfile {
  categories: OpportunityCategory[];
  keywords: string[];
  skills: string[];
  level: "1st year" | "2nd year" | "3rd year" | "final year" | "graduate";
  location_preference: string;
  search_queries: string[];
}

export interface TriagedUrl {
  url: string;
  reason: string;
}

export interface OpportunityItem {
  id: string;
  title: string;
  organization: string;
  type: OpportunityType;
  mode: OpportunityMode;
  location: string;
  deadline_text: string;
  deadline_iso: string | null;
  eligibility: string;
  stipend_or_prize: string | null;
  link: string;
  evidence: string;
  keyword_matches: string[];
  fit_score: number;
  why_it_fits: string;
  source_name: string;
  source_url: string;
}

export type SourceStatusState = "ok" | "thin" | "failed" | "unused";

export interface SourceStatusReport {
  name: string;
  url: string;
  domain: string;
  category: OpportunityCategory;
  jsHeavy: boolean;
  status: SourceStatusState;
  chars: number;
  opportunitiesFound: number;
}

export type PipelineStepId =
  | "understand"
  | "search"
  | "fetch"
  | "match"
  | "done";

export interface PageProgressPill {
  url: string;
  label: string;
  status: "fetching" | "ok" | "thin" | "failed" | "matching" | "matched";
  chars?: number;
  found?: number;
}

export type RadarSSEEvent =
  | {
      type: "step";
      step: PipelineStepId;
      message: string;
    }
  | {
      type: "understood";
      understood: UnderstoodProfile;
    }
  | {
      type: "search_summary";
      queriesRun: number;
      totalCandidates: number;
      triagedCount: number;
    }
  | {
      type: "page_status";
      page: PageProgressPill;
    }
  | {
      type: "result";
      opportunities: OpportunityItem[];
      sources: SourceStatusReport[];
      stats: {
        pagesFetched: number;
        itemsExtracted: number;
        itemsDroppedExpired: number;
        totalReturned: number;
      };
    }
  | {
      type: "error";
      message: string;
    };
