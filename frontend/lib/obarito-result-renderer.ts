import { createElement, type FC, type ReactNode } from "react";
import { isObaritoResult, type ObaritoResult } from "./obarito-result.ts";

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
          data.actions.map((action, index) => {
            const label = action.label ?? action.capability;
            const state = actionState(
              data,
              action.pendingApproval,
              action.metadata?.state,
            );
            const visibleState =
              state === "pending"
                ? "Pending approval"
                : state === "completed"
                  ? "Completed"
                  : state === "rejected"
                    ? "Rejected"
                    : "Unavailable";
            return h(
              "li",
              { key: `${action.capability}:${index}` },
              h(
                "button",
                {
                  type: "button",
                  disabled: true,
                  "aria-disabled": "true",
                  "aria-label": `${label} is unavailable`,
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
                  action.pendingApproval
                    ? "Requires server approval."
                    : "No server action is available."
                }`,
              ),
            );
          }),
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
