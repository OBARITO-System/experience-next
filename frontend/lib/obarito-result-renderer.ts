import { createElement, useState, type FC, type ReactNode } from "react";
import { isObaritoResult, type ObaritoResult } from "./obarito-result.ts";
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
  const proposal = action.pendingApproval
    ? readPersonalAction(action.metadata)
    : undefined;
  const [submission, setSubmission] = useState<
    "idle" | "pending" | "completed" | "rejected"
  >("idle");
  const label = action.label ?? action.capability;
  const state =
    submission === "idle"
      ? actionState(result, action.pendingApproval, action.metadata?.state)
      : submission;
  const visibleState =
    state === "pending"
      ? "Pending approval"
      : state === "completed"
        ? "Completed"
        : state === "rejected"
          ? "Rejected"
          : "Unavailable";
  const confirm = async () => {
    if (!proposal || submission !== "idle") return;
    setSubmission("pending");
    try {
      const response = await requestPersonalAction(proposal);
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
      setSubmission("rejected");
    }
  };
  return h(
    "li",
    null,
    h(
      "button",
      {
        type: "button",
        disabled: !proposal || submission !== "idle",
        "aria-disabled": !proposal || submission !== "idle",
        "aria-label": proposal
          ? `${label}: confirm action`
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
        proposal
          ? "Requires explicit user confirmation. The server owns execution."
          : "No verified action envelope is available."
      }`,
    ),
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
