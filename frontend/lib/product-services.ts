import type { DraftService, TaskDraftAction } from "./task-draft.ts";

export type ProductServiceSection = {
  id: string;
  title: string;
  path: readonly string[];
};

export type ProductServiceDefinition = {
  id: DraftService;
  title: string;
  description: string;
  draftAction: TaskDraftAction;
  sections: readonly ProductServiceSection[];
};

export const PRODUCT_SERVICES = {
  business: {
    id: "business",
    title: "Business",
    description:
      "Review authorized organizations, profiles, members, services, availability, requests, verification, and trust evidence.",
    draftAction: "register-business",
    sections: [
      { id: "organizations", title: "Organizations", path: ["organizations"] },
      { id: "profiles", title: "Profiles", path: ["business", "profiles"] },
      { id: "members", title: "Members", path: ["organizations", "members"] },
      { id: "services", title: "Services", path: ["business", "services"] },
      {
        id: "availability",
        title: "Availability",
        path: ["business", "availability"],
      },
      { id: "requests", title: "Requests", path: ["service-requests"] },
      {
        id: "verification",
        title: "Verification",
        path: ["business", "verification"],
      },
      { id: "trust", title: "Trust", path: ["trust", "aspects"] },
    ],
  },
  government: {
    id: "government",
    title: "Government",
    description:
      "Inspect authorized submissions, evidence, comments, corrections, decisions, appeals, and history.",
    draftAction: "prepare-government-submission",
    sections: [
      {
        id: "submissions",
        title: "Submissions",
        path: ["government", "submissions"],
      },
      { id: "evidence", title: "Evidence", path: ["government", "evidence"] },
      { id: "comments", title: "Comments", path: ["government", "comments"] },
      {
        id: "corrections",
        title: "Corrections",
        path: ["government", "corrections"],
      },
      {
        id: "decisions",
        title: "Decisions",
        path: ["government", "decisions"],
      },
      { id: "appeals", title: "Appeals", path: ["government", "appeals"] },
      { id: "history", title: "History", path: ["government", "history"] },
    ],
  },
  trust: {
    id: "trust",
    title: "Trust",
    description:
      "Review aspect summaries, consented contributions, corrections, withdrawals, provider responses, and disputes.",
    draftAction: "contribute-trust",
    sections: [
      { id: "aspects", title: "Aspects", path: ["trust", "aspects"] },
      {
        id: "contributions",
        title: "Contributions",
        path: ["trust", "contributions"],
      },
      {
        id: "corrections",
        title: "Corrections",
        path: ["trust", "corrections"],
      },
      {
        id: "withdrawals",
        title: "Withdrawals",
        path: ["trust", "withdrawals"],
      },
      {
        id: "responses",
        title: "Provider responses",
        path: ["trust", "responses"],
      },
      { id: "disputes", title: "Disputes", path: ["trust", "disputes"] },
    ],
  },
  workspace: {
    id: "workspace",
    title: "Workspace",
    description:
      "Work with authorized documents, tasks, memory, projects, private references, drafts, and recovery state.",
    draftAction: "create-workspace-task",
    sections: [
      { id: "documents", title: "Documents", path: ["workspace", "documents"] },
      { id: "tasks", title: "Tasks", path: ["tasks"] },
      { id: "memory", title: "Memory", path: ["memory"] },
      { id: "projects", title: "Projects", path: ["workspace", "projects"] },
      {
        id: "references",
        title: "Private references",
        path: ["workspace", "references"],
      },
      { id: "drafts", title: "Drafts", path: ["workspace", "drafts"] },
      { id: "recovery", title: "Recovery", path: ["workspace", "recovery"] },
    ],
  },
} as const satisfies Record<DraftService, ProductServiceDefinition>;
