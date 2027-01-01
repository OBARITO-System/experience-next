import { createElement, useState, type FC, type ReactNode } from "react";
import { isObaritoResult, type ObaritoResult } from "./obarito-result.ts";
import {
  readKnowledgeContributionPreparation,
  readPreparedKnowledgeContribution,
  requestKnowledgeContributionConsent,
  requestKnowledgeContributionPreparation,
} from "./knowledge-client.ts";
import {
  readPersonalAction,
  requestPersonalAction,
} from "./personal-actions.ts";

const h = createElement;

const actionState = (
  result: ObaritoResult,
  pendingApproval: boolean,
  state: unknown,
) => {
  if (state === "pending" || state === "rejected" || state === "completed") {
    return state;
  }
  if (pendingApproval) return "pending" as const;
  if (result.status === "completed") return "completed" as const;
  if (result.status === "failed" || result.status === "cancelled") {
    return "rejected" as const;
  }
  return "unavailable" as const;
};

const ActionDescriptor: FC<{
  action: NonNullable<ObaritoResult["actions"]>[number];
  result: ObaritoResult;
}> = ({ action, result }) => {
  const personalProposal = action.pendingApproval
    ? readPersonalAction(action.metadata)
    : undefined;
  const contributionProposal =
    action.capability === "knowledge.contribution.prepare" &&
    action.pendingApproval
      ? readKnowledgeContributionPreparation(action.metadata)
      : undefined;
  const storageKey = contributionProposal
    ? `obarito:contribution-action:${contributionProposal.proposalId}`
    : undefined;
  const [storedContribution, setStoredContribution] = useState<{
    stage: "idle" | "prepared" | "completed";
    body?: unknown;
  }>(() => {
    if (storageKey && typeof window !== "undefined") {
      try {
        const raw = window.localStorage.getItem(storageKey);
        if (raw) {
          const stored = JSON.parse(raw) as {
            stage?: unknown;
            body?: unknown;
          };
          if (stored.stage === "prepared" || stored.stage === "completed") {
            return {
              stage: stored.stage,
              ...(stored.body !== undefined ? { body: stored.body } : {}),
            };
          }
        }
      } catch {
        window.localStorage.removeItem(storageKey);
      }
    }
    return { stage: "idle" };
  });
  const preparedContribution =
    storedContribution.stage === "prepared"
      ? readPreparedKnowledgeContribution(storedContribution.body)
      : undefined;
  const [submission, setSubmission] = useState<
    "idle" | "pending" | "completed" | "rejected"
  >(
    storedContribution.stage === "completed" &&
      preparedContribution === undefined
      ? "completed"
      : "idle",
  );
  const [actionError, setActionError] = useState("");
  const idempotencyKey = (operation: "prepare" | "consent") => {
    if (storageKey && typeof window !== "undefined") {
      const key = `${storageKey}:${operation}`;
      const saved = window.localStorage.getItem(key);
      if (saved) return saved;
      const generated = crypto.randomUUID();
      window.localStorage.setItem(key, generated);
      return generated;
    }
    return crypto.randomUUID();
  };
  const label = action.label ?? action.capability;
  const state =
    submission === "idle"
      ? actionState(result, action.pendingApproval, action.metadata?.state)
      : submission;
  const visibleState =
    preparedContribution
      ? "Prepared; publication consent required"
      : state === "pending"
      ? "Pending approval"
      : state === "completed"
        ? "Completed"
        : state === "rejected"
          ? "Rejected"
          : "Unavailable";
  const confirm = async () => {
    if (submission !== "idle") return;
    setActionError("");
    setSubmission("pending");
    try {
      let response: Response;
      if (contributionProposal && !preparedContribution) {
        response = await requestKnowledgeContributionPreparation(
          contributionProposal,
          idempotencyKey("prepare"),
        );
        const body: unknown = await response.json();
        const prepared = response.ok
          ? readPreparedKnowledgeContribution(body)
          : undefined;
        if (!prepared) {
          setActionError(
            typeof body === "object" &&
              body !== null &&
              "code" in body &&
              typeof body.code === "string"
              ? body.code
              : "Contribution preparation failed.",
          );
          setSubmission("idle");
          return;
        }
        const next = { stage: "prepared" as const, body };
        setStoredContribution(next);
        if (storageKey) {
          window.localStorage.setItem(storageKey, JSON.stringify(next));
        }
        setSubmission("idle");
        return;
      }
      if (contributionProposal && preparedContribution) {
        response = await requestKnowledgeContributionConsent(
          preparedContribution,
          idempotencyKey("consent"),
        );
        if (!response.ok) {
          setActionError("Publication consent failed.");
          setSubmission("idle");
          return;
        }
        const next = { stage: "completed" as const };
        setStoredContribution(next);
        if (storageKey) {
          window.localStorage.setItem(storageKey, JSON.stringify(next));
        }
        setSubmission("completed");
        return;
      }
      if (!personalProposal) {
        setSubmission("rejected");
        return;
      }
      response = await requestPersonalAction(personalProposal);
      if (!response.ok) {
        setSubmission("rejected");
        return;
      }
      const body: unknown = await response.json();
      if (
        typeof body !== "object" ||
        body === null ||
        !("status" in body) ||
        (body.status !== "accepted" && body.status !== "succeeded")
      ) {
        setSubmission("rejected");
        return;
      }
      setSubmission(body.status === "succeeded" ? "completed" : "pending");
    } catch {
      if (contributionProposal) {
        setActionError("Contribution action is unavailable.");
        setSubmission("idle");
      } else {
        setSubmission("rejected");
      }
    }
  };
  return h(
    "li",
    null,
    h(
      "button",
      {
        type: "button",
        disabled:
          (!personalProposal && !contributionProposal) ||
          submission !== "idle",
        "aria-disabled":
          (!personalProposal && !contributionProposal) ||
          submission !== "idle",
        "aria-label":
          personalProposal || contributionProposal
            ? preparedContribution
              ? `${label}: grant publication consent`
              : `${label}: confirm action`
          : `${label} is unavailable`,
        onClick: () => void confirm(),
      },
      label,
    ),
    h(
      "span",
      {
        className: "text-muted-foreground text-xs",
        "data-action-state": state,
      },
      visibleState,
    ),
    h(
      "span",
      { className: "sr-only" },
      ` Version ${action.version}. ${
        personalProposal || contributionProposal
          ? "Requires explicit user confirmation. The server owns execution."
          : "No verified action envelope is available."
      }`,
    ),
    actionError
      ? h(
          "span",
          { className: "text-destructive text-xs", role: "status" },
          actionError,
        )
      : null,
  );
};

const ResultContent: FC<{ result: ObaritoResult }> = ({ result }) => {
  switch (result.kind) {
    case "text":
      return h("p", { className: "aui-ob-result-text" }, result.content);
    case "list":
      return h(
        "ul",
        { className: "aui-ob-result-list", "aria-label": "Result list" },
        result.content.map((item, index) =>
          h("li", { key: `${index}:${item}` }, item),
        ),
      );
    case "table":
      return h(
        "div",
        {
          className: "aui-ob-result-table-wrapper overflow-x-auto",
          role: "region",
          "aria-label": "Result table",
          tabIndex: 0,
        },
        h(
          "table",
          { className: "aui-ob-result-table" },
          h(
            "thead",
            null,
            h(
              "tr",
              null,
              result.content.columns.map((column, index) =>
                h("th", { key: `${index}:${column}`, scope: "col" }, column),
              ),
            ),
          ),
          h(
            "tbody",
            null,
            result.content.rows.map((row, rowIndex) =>
              h(
                "tr",
                { key: rowIndex },
                row.map((cell, columnIndex) =>
                  h("td", { key: columnIndex }, cell),
                ),
              ),
            ),
          ),
        ),
      );
    case "document":
      return h(
        "article",
        {
          className: "aui-ob-result-document whitespace-pre-wrap",
          "aria-label": "Document result",
        },
        result.content,
      );
    case "approval":
      return h(
        "section",
        {
          className: "aui-ob-result-approval",
          "aria-label": "Approval required",
        },
        h("p", null, result.content),
        h(
          "p",
          { className: "text-muted-foreground text-sm" },
          "No action is available from this result.",
        ),
      );
  }
};

export const ObaritoResultView: FC<{ data: unknown }> = ({ data }) => {
  if (!isObaritoResult(data)) return null;

  const actions = data.actions?.length
    ? h(
        "section",
        { "aria-label": "Action descriptors" },
        h(
          "ul",
          { className: "aui-ob-result-actions" },
          data.actions.map((action, index) =>
            h(ActionDescriptor, {
              key: `${action.capability}:${index}`,
              action,
              result: data,
            }),
          ),
        ),
      )
    : null;

  const citations: ReactNode = data.citations?.length
    ? h(
        "aside",
        {
          className: "aui-ob-result-sources",
          "aria-label": "Sources",
        },
        h("h3", null, "Sources"),
        h(
          "ul",
          null,
          data.citations.map((citation, index) => {
            const label =
              citation.label ?? citation.attribution ?? `Source ${index + 1}`;
            const identity = `${citation.sourceId}, ${citation.revisionId}`;
            return h(
              "li",
              { key: `${citation.sourceId}:${citation.revisionId}` },
              citation.uri
                ? h(
                    "a",
                    {
                      href: new URL(citation.uri).href,
                      target: "_blank",
                      rel: "noopener noreferrer",
                      "aria-label": `Open source: ${label}`,
                    },
                    label,
                  )
                : `${label} (${identity})`,
            );
          }),
        ),
      )
    : null;

  return h(
    "div",
    {
      className: "aui-ob-result flex flex-col gap-3",
      "data-result-kind": data.kind,
      "data-result-status": data.status,
    },
    h(ResultContent, { result: data }),
    actions,
    citations,
  );
};
