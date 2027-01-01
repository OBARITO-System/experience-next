"use client";

import {
  requestProductService,
  ProductServiceError,
} from "@/lib/product-service-client";
import {
  PRODUCT_SERVICES,
  type ProductServiceDefinition,
  type ProductServiceSection,
} from "@/lib/product-services";
import {
  activeTaskDraft,
  addTaskDraftSources,
  beginTaskDraftExecution,
  cancelTaskDraft,
  confirmTaskDraft,
  createCompletedRecordChange,
  createTaskDraft,
  getTaskDraftDefinition,
  nextTaskDraftQuestion,
  pauseTaskDraft,
  removeTaskDraftSource,
  resumeTaskDraft,
  retryTaskDraftExecution,
  saveTaskDraft,
  setTaskDraftScope,
  taskDraftReadback,
  undoTaskDraft,
  updateTaskDraft,
  type DraftOwner,
  type DraftService,
  type TaskDraft,
} from "@/lib/task-draft";
import {
  configureTaskDraftOwner,
  configureTaskDraftScope,
  currentTaskDraftOwner,
  currentTaskDraftScope,
  draftOwnerFromUser,
  taskDraftOwnerReady,
} from "@/lib/task-draft-owner";
import {
  executeTaskDraftService,
  reconcileTaskDraftService,
} from "@/lib/task-draft-service";
import {
  workspaceCatalogContract,
  workspaceCatalogIdempotencyKey,
  type WorkspaceCatalogCandidate,
  type WorkspaceCatalogResolution,
  WorkspaceCatalogError,
} from "@/lib/workspace-catalog-contract";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const fieldClass =
  "w-full rounded-xl border border-[#d9adb9] bg-white px-3 py-2.5 text-sm text-[#3d1824] outline-none focus:border-[#7d1f3b] focus:ring-2 focus:ring-[#a84c69]/20";
const primaryButton =
  "rounded-xl bg-[#7d1f3b] px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButton =
  "rounded-xl border border-[#d9adb9] bg-white px-4 py-2.5 text-sm font-medium text-[#7d1f3b] disabled:cursor-not-allowed disabled:opacity-50";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const recordsFromPayload = (payload: unknown) => {
  if (Array.isArray(payload)) return payload.filter(isRecord);
  if (!isRecord(payload)) return [];
  for (const key of [
    "items",
    "records",
    "results",
    "organizations",
    "profiles",
    "members",
    "services",
    "requests",
    "submissions",
    "contributions",
    "projects",
    "documents",
    "tasks",
  ]) {
    if (Array.isArray(payload[key])) return payload[key].filter(isRecord);
  }
  return [payload];
};

const textFromRecord = (
  item: Record<string, unknown>,
  keys: readonly string[],
) => {
  for (const key of keys) {
    const value = item[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
};

const recordId = (item: Record<string, unknown>) =>
  textFromRecord(item, [
    "id",
    "recordId",
    "organizationId",
    "projectId",
    "documentId",
    "taskId",
    "submissionId",
    "contributionId",
  ]);

const recordTitle = (item: Record<string, unknown>, fallback: string) =>
  textFromRecord(item, ["title", "name", "label", "subject", "summary"]) ??
  fallback;

const errorMessage = (error: unknown) =>
  error instanceof ProductServiceError
    ? `${error.code}${error.detail ? `: ${error.detail}` : ` (${error.status})`}`
    : error instanceof Error
      ? error.message
      : "The service is unavailable.";

const DraftEditor = ({
  draft,
  onDraftChange,
}: {
  draft: TaskDraft;
  onDraftChange: (draft: TaskDraft) => void;
}) => {
  const definition = getTaskDraftDefinition(draft.intendedAction);
  const [values, setValues] = useState<Record<string, string>>(draft.values);
  const [notice, setNotice] = useState("");
  const [working, setWorking] = useState(false);
  const interruptedExecution = useRef<string | undefined>(
    draft.state === "executing" ? draft.execution?.id : undefined,
  );

  const commit = async (next: TaskDraft) => {
    const persisted = await saveTaskDraft(next);
    onDraftChange(persisted);
  };

  const act = async (action: () => TaskDraft) => {
    try {
      await commit(action());
      setNotice("");
    } catch (error) {
      setNotice(errorMessage(error));
    }
  };

  const submit = async () => {
    if (!draft.confirmation) {
      setNotice("Confirm the exact version before submission.");
      return;
    }
    setWorking(true);
    setNotice("");
    try {
      const executing = beginTaskDraftExecution(draft, draft.confirmation.id);
      await commit(executing);
      const settled = await executeTaskDraftService(executing);
      onDraftChange(settled);
      if (settled.state === "failed") {
        setNotice(
          settled.execution?.error ??
            "The service did not execute the request. No receipt was returned.",
        );
      }
    } catch (error) {
      setNotice(errorMessage(error));
    } finally {
      setWorking(false);
    }
  };

  const retry = async () => {
    setWorking(true);
    setNotice("");
    try {
      const retrying = retryTaskDraftExecution(draft);
      await commit(retrying);
      const settled = await executeTaskDraftService(retrying);
      onDraftChange(settled);
      if (settled.state === "failed") {
        setNotice(
          settled.execution?.error ??
            "The service operation failed without a receipt.",
        );
      }
    } catch (error) {
      setNotice(errorMessage(error));
    } finally {
      setWorking(false);
    }
  };

  const reconcile = useCallback(async () => {
    setWorking(true);
    setNotice("");
    try {
      const reconciled = await reconcileTaskDraftService(draft);
      onDraftChange(reconciled);
      if (reconciled.state === "executing") {
        setNotice(
          "The authoritative service still reports this operation as pending. The same idempotency key is retained.",
        );
      } else if (reconciled.state === "failed") {
        setNotice(
          reconciled.execution?.error ??
            "The service reported a failed operation.",
        );
      }
    } catch (error) {
      setNotice(errorMessage(error));
    } finally {
      setWorking(false);
    }
  }, [draft, onDraftChange]);

  useEffect(() => {
    const executionId = draft.execution?.id;
    if (
      draft.state !== "executing" ||
      !executionId ||
      interruptedExecution.current !== executionId
    ) {
      return;
    }
    interruptedExecution.current = undefined;
    void reconcile();
  }, [draft, reconcile]);

  if (!definition) {
    return (
      <p className="text-sm text-[#7d1f3b]" role="alert">
        This draft action is unavailable. No request has been submitted.
      </p>
    );
  }

  const terminal = draft.state === "completed" || draft.state === "cancelled";
  return (
    <section
      className="rounded-2xl border border-[#ead8dd] bg-white p-4 sm:p-6"
      aria-labelledby="draft-heading"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold tracking-[0.14em] text-[#a47784] uppercase">
            Shared with conversation
          </p>
          <h2
            id="draft-heading"
            className="mt-1 text-xl font-semibold text-[#3d1824]"
          >
            {definition.title}
          </h2>
          <p className="mt-1 text-sm text-[#71545e]">
            {definition.description}
          </p>
        </div>
        <div className="text-right text-xs text-[#8d6874]">
          <p>Version {draft.revision}</p>
          <p className="mt-1 font-medium text-[#7d1f3b]">{draft.state}</p>
          <p className="mt-1 break-all">{draft.id}</p>
        </div>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        {definition.fields.map((field) => (
          <label
            key={field.key}
            className={field.multiline ? "md:col-span-2" : ""}
          >
            <span className="mb-1.5 block text-sm font-medium text-[#5c1a2d]">
              {field.label}
              {field.required ? " *" : ""}
            </span>
            {field.multiline ? (
              <textarea
                className={`${fieldClass} min-h-28 resize-y`}
                value={values[field.key] ?? ""}
                disabled={!draft.permissions.canEdit}
                onChange={(event) =>
                  setValues((current) => ({
                    ...current,
                    [field.key]: event.target.value,
                  }))
                }
              />
            ) : (
              <input
                className={fieldClass}
                value={values[field.key] ?? ""}
                disabled={!draft.permissions.canEdit}
                onChange={(event) =>
                  setValues((current) => ({
                    ...current,
                    [field.key]: event.target.value,
                  }))
                }
              />
            )}
          </label>
        ))}
      </div>

      {(draft.activeOrganizationId || draft.activeWorkspaceId) && (
        <dl className="mt-4 grid gap-2 rounded-xl bg-[#fff7f9] p-3 text-xs text-[#71545e] sm:grid-cols-2">
          {draft.activeOrganizationId && (
            <>
              <dt className="font-medium">Active organization</dt>
              <dd>{draft.activeOrganizationId}</dd>
            </>
          )}
          {draft.activeWorkspaceId && (
            <>
              <dt className="font-medium">Active workspace</dt>
              <dd>{draft.activeWorkspaceId}</dd>
            </>
          )}
        </dl>
      )}

      {draft.missing.length > 0 && (
        <p className="mt-4 text-sm text-[#7d1f3b]" role="status">
          {nextTaskDraftQuestion(draft)}
        </p>
      )}
      {draft.uncertain.length > 0 && (
        <p className="mt-4 text-sm text-[#7d1f3b]" role="alert">
          {nextTaskDraftQuestion(draft)}
        </p>
      )}

      {draft.sourceRefs.length > 0 && (
        <div className="mt-4 rounded-xl bg-[#fff7f9] p-3">
          <h3 className="text-sm font-semibold text-[#5c1a2d]">
            Stable source references
          </h3>
          <ul className="mt-2 space-y-1 text-xs text-[#71545e]">
            {draft.sourceRefs.map((source) => (
              <li key={`${source.kind}:${source.id}`}>
                {source.title ?? source.id}
                {source.page ? ` · page ${source.page}` : ""}
                <code className="ml-2">{source.id}</code>
              </li>
            ))}
          </ul>
        </div>
      )}

      {draft.confirmation && (
        <div className="mt-4 rounded-xl border border-[#d9adb9] bg-[#fff7f9] p-4">
          <h3 className="text-sm font-semibold text-[#5c1a2d]">
            Exact confirmation
          </h3>
          <p className="mt-1 text-sm whitespace-pre-wrap text-[#71545e]">
            {taskDraftReadback(draft)}
          </p>
          <p className="mt-2 text-xs break-all text-[#8d6874]">
            Confirmation {draft.confirmation.id} · fingerprint{" "}
            {draft.confirmation.fingerprint}
          </p>
        </div>
      )}

      {draft.execution?.receiptId && (
        <p className="mt-4 rounded-xl bg-[#eef8f0] p-3 text-sm text-[#245d34]">
          Authoritative receipt: <code>{draft.execution.receiptId}</code>
        </p>
      )}

      {notice && (
        <p className="mt-4 text-sm text-[#9b263f]" role="alert">
          {notice}
        </p>
      )}

      <div className="mt-5 flex flex-wrap gap-2">
        {!terminal && draft.permissions.canEdit && (
          <button
            type="button"
            className={secondaryButton}
            onClick={() =>
              void act(() => updateTaskDraft(draft, values, "manual form save"))
            }
          >
            Save draft
          </button>
        )}
        {!terminal && draft.permissions.canEdit && draft.history.length > 0 && (
          <button
            type="button"
            className={secondaryButton}
            onClick={() => void act(() => undoTaskDraft(draft))}
          >
            Undo
          </button>
        )}
        {draft.state === "ready" && (
          <button
            type="button"
            className={primaryButton}
            onClick={() => void act(() => confirmTaskDraft(draft))}
          >
            Review and confirm exact version
          </button>
        )}
        {draft.state === "confirmation" && (
          <button
            type="button"
            className={primaryButton}
            disabled={working}
            onClick={() => void submit()}
          >
            {working ? "Submitting…" : "Submit confirmed version once"}
          </button>
        )}
        {draft.state === "failed" && (
          <button
            type="button"
            className={primaryButton}
            disabled={working}
            onClick={() => void retry()}
          >
            {working ? "Retrying…" : "Retry with the same idempotency key"}
          </button>
        )}
        {draft.state === "executing" && (
          <button
            type="button"
            className={primaryButton}
            disabled={working}
            onClick={() => void reconcile()}
          >
            {working ? "Checking…" : "Reload authoritative service status"}
          </button>
        )}
        {["collecting", "clarification", "ready", "confirmation"].includes(
          draft.state,
        ) && (
          <button
            type="button"
            className={secondaryButton}
            onClick={() => void act(() => pauseTaskDraft(draft))}
          >
            Pause
          </button>
        )}
        {draft.state === "paused" && (
          <button
            type="button"
            className={secondaryButton}
            onClick={() => void act(() => resumeTaskDraft(draft))}
          >
            Resume
          </button>
        )}
        {!terminal && draft.state !== "executing" && (
          <button
            type="button"
            className={secondaryButton}
            onClick={() => void act(() => cancelTaskDraft(draft))}
          >
            Cancel draft
          </button>
        )}
        {draft.state === "completed" && (
          <>
            <button
              type="button"
              className={secondaryButton}
              onClick={() =>
                void act(() => createCompletedRecordChange(draft, "amend"))
              }
            >
              Amend completed record
            </button>
            <button
              type="button"
              className={secondaryButton}
              onClick={() =>
                void act(() => createCompletedRecordChange(draft, "cancel"))
              }
            >
              Request completed-record cancellation
            </button>
          </>
        )}
      </div>
    </section>
  );
};

const WorkspaceSourceFinder = ({
  draft,
  onDraftChange,
}: {
  draft: TaskDraft;
  onDraftChange: (draft: TaskDraft) => void;
}) => {
  const [clue, setClue] = useState("");
  const [content, setContent] = useState("");
  const [approximateDate, setApproximateDate] = useState("");
  const [page, setPage] = useState("");
  const [candidates, setCandidates] = useState<WorkspaceCatalogCandidate[]>([]);
  const [notice, setNotice] = useState("");
  const [ambiguity, setAmbiguity] = useState("");
  const [resolution, setResolution] =
    useState<WorkspaceCatalogResolution | null>(null);
  const [busy, setBusy] = useState("");
  const workspaceId = draft.activeWorkspaceId;

  const reportCatalogError = (error: unknown) => {
    setNotice(
      error instanceof WorkspaceCatalogError
        ? `${error.code}${error.detail ? `: ${error.detail}` : ""}`
        : errorMessage(error),
    );
  };

  const search = async () => {
    if (!workspaceId) {
      setNotice(
        "Select an authorized Workspace project before searching its catalog.",
      );
      return;
    }
    if (!clue.trim() && !content.trim()) {
      setNotice("Enter an approximate filename clue or content phrase.");
      return;
    }
    setBusy("search");
    setNotice("");
    setAmbiguity("");
    setResolution(null);
    try {
      const result = await workspaceCatalogContract.search({
        workspaceId,
        ...(clue.trim() ? { clue: clue.trim() } : {}),
        ...(content.trim() ? { content: content.trim() } : {}),
        ...(approximateDate ? { approximateDate } : {}),
      });
      setCandidates(result.candidates);
      if (result.ambiguous) {
        setAmbiguity(
          result.ambiguityReason ??
            `${result.candidates.length} candidates match. Choose the exact source and page.`,
        );
      } else if (result.candidates.length === 0) {
        setNotice("No authorized source matched this search.");
      }
    } catch (error) {
      setCandidates([]);
      reportCatalogError(error);
    } finally {
      setBusy("");
    }
  };

  const attach = async (candidate: WorkspaceCatalogCandidate) => {
    if (!workspaceId) return;
    const selectedPage = page ? Number(page) : undefined;
    if (
      selectedPage !== undefined &&
      (!Number.isInteger(selectedPage) || selectedPage < 1)
    ) {
      setNotice("The page must be a positive whole number.");
      return;
    }
    setBusy(candidate.fileId);
    setNotice("");
    try {
      const reference = await workspaceCatalogContract.attach({
        workspaceId,
        fileId: candidate.fileId,
        expectedVersion: candidate.version,
        selection: selectedPage !== undefined ? { page: selectedPage } : {},
        idempotencyKey: await workspaceCatalogIdempotencyKey("attach", [
          draft.id,
          candidate.fileId,
          candidate.version,
          selectedPage ?? "matched",
        ]),
      });
      const next = addTaskDraftSources(draft, [
        {
          id: reference.referenceId,
          kind: "document",
          title: candidate.filename,
          ...reference.selection,
          fileId: reference.fileId,
          sourceId: reference.sourceId,
          accountId: reference.accountId,
          workspaceId: reference.workspaceId,
          version: reference.version,
          etag: reference.etag,
        },
      ]);
      onDraftChange(await saveTaskDraft(next));
      setResolution(null);
      setNotice(`Attached ${candidate.filename} as a stable source reference.`);
    } catch (error) {
      reportCatalogError(error);
    } finally {
      setBusy("");
    }
  };

  const retrieve = async (sourceId: string) => {
    const source = draft.sourceRefs.find((item) => item.id === sourceId);
    if (!workspaceId || !source?.etag) return;
    setBusy(sourceId);
    setNotice("");
    setResolution(null);
    try {
      setResolution(
        await workspaceCatalogContract.retrieve({
          workspaceId,
          referenceId: source.id,
          etag: source.etag,
        }),
      );
    } catch (error) {
      reportCatalogError(error);
    } finally {
      setBusy("");
    }
  };

  const revoke = async (sourceId: string) => {
    const source = draft.sourceRefs.find((item) => item.id === sourceId);
    if (!workspaceId || !source?.etag) return;
    setBusy(sourceId);
    setNotice("");
    try {
      try {
        await workspaceCatalogContract.revoke({
          workspaceId,
          referenceId: source.id,
          etag: source.etag,
          idempotencyKey: await workspaceCatalogIdempotencyKey("revoke", [
            draft.id,
            source.id,
          ]),
        });
      } catch (error) {
        if (!(error instanceof WorkspaceCatalogError) || error.status !== 404) {
          throw error;
        }
      }
      onDraftChange(
        await saveTaskDraft(removeTaskDraftSource(draft, source.id)),
      );
      setResolution(null);
      setNotice("The stable source reference was revoked and removed.");
    } catch (error) {
      reportCatalogError(error);
    } finally {
      setBusy("");
    }
  };

  return (
    <section
      className="rounded-2xl border border-[#ead8dd] bg-white p-4 sm:p-6"
      aria-labelledby="file-discovery-heading"
    >
      <h2
        id="file-discovery-heading"
        className="text-lg font-semibold text-[#3d1824]"
      >
        Find an authorized Workspace source
      </h2>
      <p className="mt-1 text-sm text-[#71545e]">
        Search the browser-authorized Workspace by approximate clue, content,
        date, or page. No device paths or file bytes enter the draft.
      </p>
      {!workspaceId && (
        <p
          className="mt-4 rounded-xl border border-[#ead8dd] bg-[#fff7f9] p-3 text-sm text-[#71545e]"
          role="status"
        >
          Select an authorized project above before searching the Workspace
          catalog. Draft {draft.id} remains unchanged.
        </p>
      )}
      <form
        className="mt-4 grid gap-3 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          void search();
        }}
      >
        <label className="grid gap-1 text-sm text-[#5c1a2d] sm:col-span-2">
          Approximate filename clue
          <input
            className={fieldClass}
            value={clue}
            disabled={!workspaceId || busy === "search"}
            onChange={(event) => setClue(event.target.value)}
          />
        </label>
        <label className="grid gap-1 text-sm text-[#5c1a2d] sm:col-span-2">
          Content phrase
          <input
            className={fieldClass}
            value={content}
            disabled={!workspaceId || busy === "search"}
            onChange={(event) => setContent(event.target.value)}
          />
        </label>
        <label className="grid gap-1 text-sm text-[#5c1a2d]">
          Approximate date
          <input
            type="date"
            className={fieldClass}
            value={approximateDate}
            disabled={!workspaceId || busy === "search"}
            onChange={(event) => setApproximateDate(event.target.value)}
          />
        </label>
        <label className="grid gap-1 text-sm text-[#5c1a2d]">
          Exact page to attach
          <input
            type="number"
            min="1"
            step="1"
            className={fieldClass}
            value={page}
            disabled={!workspaceId || busy === "search"}
            onChange={(event) => setPage(event.target.value)}
          />
        </label>
        <button
          type="submit"
          className={`${primaryButton} sm:justify-self-start`}
          disabled={!workspaceId || busy === "search"}
        >
          {busy === "search" ? "Searching…" : "Search authorized sources"}
        </button>
      </form>
      {notice && (
        <p className="mt-4 text-sm text-[#71545e]" role="status">
          {notice}
        </p>
      )}
      {ambiguity && (
        <p className="mt-4 text-sm text-[#7d1f3b]" role="alert">
          {ambiguity}
        </p>
      )}
      {candidates.length > 0 && (
        <ul className="mt-4 grid gap-3 lg:grid-cols-2">
          {candidates.map((candidate) => (
            <li
              key={candidate.fileId}
              className="rounded-xl border border-[#ead8dd] bg-[#fffafb] p-4"
            >
              <h3 className="font-semibold text-[#3d1824]">
                {candidate.filename}
              </h3>
              <p className="mt-1 text-xs text-[#8d6874]">
                Version {candidate.version} · {candidate.mediaType}
                {candidate.pageCount ? ` · ${candidate.pageCount} pages` : ""}
              </p>
              {candidate.passages.slice(0, 2).map((passage, index) => (
                <p
                  key={`${candidate.fileId}:${passage.start}:${index}`}
                  className="mt-2 text-sm text-[#71545e]"
                >
                  {passage.page ? `Page ${passage.page}: ` : ""}
                  {passage.preview}
                </p>
              ))}
              <button
                type="button"
                className={`${secondaryButton} mt-3`}
                disabled={busy !== "" || !draft.permissions.canEdit}
                onClick={() => void attach(candidate)}
              >
                {busy === candidate.fileId
                  ? "Attaching…"
                  : page
                    ? `Attach page ${page}`
                    : "Attach matched content"}
              </button>
            </li>
          ))}
        </ul>
      )}
      {draft.sourceRefs.filter((source) => source.etag).length > 0 && (
        <div className="mt-6">
          <h3 className="text-sm font-semibold text-[#5c1a2d]">
            Attached stable references
          </h3>
          <ul className="mt-2 space-y-2">
            {draft.sourceRefs
              .filter((source) => source.etag)
              .map((source) => (
                <li
                  key={source.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#fff7f9] p-3 text-sm text-[#71545e]"
                >
                  <span>
                    {source.title ?? source.id}
                    {source.page ? ` · page ${source.page}` : ""}
                  </span>
                  <span className="flex gap-2">
                    <button
                      type="button"
                      className={secondaryButton}
                      disabled={busy !== ""}
                      onClick={() => void retrieve(source.id)}
                    >
                      Verify selection
                    </button>
                    <button
                      type="button"
                      className={secondaryButton}
                      disabled={busy !== "" || !draft.permissions.canEdit}
                      onClick={() => void revoke(source.id)}
                    >
                      Revoke
                    </button>
                  </span>
                </li>
              ))}
          </ul>
        </div>
      )}
      {resolution && (
        <div className="mt-4 rounded-xl border border-[#ead8dd] bg-[#fff7f9] p-4">
          <h3 className="text-sm font-semibold text-[#5c1a2d]">
            Verified selection: {resolution.filename}
          </h3>
          {resolution.passages.map((passage, index) => (
            <p
              key={`${resolution.referenceId}:${index}`}
              className="mt-2 text-sm whitespace-pre-wrap text-[#71545e]"
            >
              {passage.page ? `Page ${passage.page}: ` : ""}
              {passage.text}
            </p>
          ))}
        </div>
      )}
    </section>
  );
};

const ServiceRecords = ({
  definition,
  section,
  draft,
  onDraftChange,
}: {
  definition: ProductServiceDefinition;
  section: ProductServiceSection;
  draft: TaskDraft | undefined;
  onDraftChange: (draft: TaskDraft) => void;
}) => {
  const [records, setRecords] = useState<Record<string, unknown>[]>([]);
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const requestNumber = useRef(0);
  const abort = useRef<AbortController | undefined>(undefined);

  const load = useCallback(async () => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    const requestId = ++requestNumber.current;
    setLoading(true);
    setNotice("");
    try {
      const response = await requestProductService<unknown>({
        path: section.path,
        signal: controller.signal,
      });
      if (controller.signal.aborted || requestId !== requestNumber.current) {
        return;
      }
      const items = recordsFromPayload(response.data);
      setRecords(items);
      setNotice(
        items.length === 0
          ? `The ${section.title} service returned no authorized records.`
          : "",
      );
    } catch (error) {
      if (controller.signal.aborted || requestId !== requestNumber.current) {
        return;
      }
      setRecords([]);
      setNotice(errorMessage(error));
    } finally {
      if (!controller.signal.aborted && requestId === requestNumber.current) {
        setLoading(false);
      }
    }
  }, [section.path, section.title]);

  useEffect(() => {
    queueMicrotask(() => void load());
    return () => {
      requestNumber.current += 1;
      abort.current?.abort();
    };
  }, [load]);

  const selectScope = async (record: Record<string, unknown>) => {
    if (!draft) return;
    const id = recordId(record);
    if (!id) return;
    try {
      const next =
        definition.id === "business"
          ? setTaskDraftScope(draft, { activeOrganizationId: id })
          : definition.id === "workspace"
            ? setTaskDraftScope(draft, { activeWorkspaceId: id })
            : draft;
      if (next === draft) return;
      onDraftChange(await saveTaskDraft(next));
    } catch (error) {
      setNotice(errorMessage(error));
    }
  };

  return (
    <section aria-labelledby="service-records-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2
          id="service-records-heading"
          className="text-lg font-semibold text-[#3d1824]"
        >
          {section.title}
        </h2>
        <button
          type="button"
          className={secondaryButton}
          disabled={loading}
          onClick={() => void load()}
        >
          {loading ? "Loading…" : "Reload"}
        </button>
      </div>
      {notice && (
        <p className="mt-3 text-sm text-[#71545e]" role="status">
          {notice}
        </p>
      )}
      {!loading && records.length > 0 && (
        <ul className="mt-4 grid gap-3 lg:grid-cols-2">
          {records.map((item, index) => {
            const id = recordId(item);
            const title = recordTitle(item, `${section.title} ${index + 1}`);
            const status = textFromRecord(item, ["status", "state", "outcome"]);
            const summary = textFromRecord(item, [
              "description",
              "snippet",
              "summary",
            ]);
            const canSelect =
              Boolean(draft) &&
              Boolean(id) &&
              ((definition.id === "business" &&
                (section.id === "organizations" ||
                  section.id === "profiles")) ||
                (definition.id === "workspace" && section.id === "projects"));
            return (
              <li
                key={id ?? `${title}:${index}`}
                className="rounded-2xl border border-[#ead8dd] bg-white p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 className="font-semibold text-[#3d1824]">{title}</h3>
                  {status && (
                    <span className="rounded-full bg-[#f7edf0] px-2 py-1 text-xs text-[#7d1f3b]">
                      {status}
                    </span>
                  )}
                </div>
                {summary && (
                  <p className="mt-2 text-sm text-[#71545e]">{summary}</p>
                )}
                {id && (
                  <p className="mt-2 text-xs break-all text-[#8d6874]">
                    <code>{id}</code>
                  </p>
                )}
                {canSelect && (
                  <button
                    type="button"
                    className={`${secondaryButton} mt-3`}
                    onClick={() => void selectScope(item)}
                  >
                    Use as active scope
                  </button>
                )}
                <details className="mt-3 text-xs text-[#71545e]">
                  <summary className="cursor-pointer">
                    Inspect authorized record
                  </summary>
                  <pre className="mt-2 max-h-64 overflow-auto rounded-xl bg-[#fff7f9] p-3 whitespace-pre-wrap">
                    {JSON.stringify(item, null, 2)}
                  </pre>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};

const ownerLabel = (owner: DraftOwner | undefined) =>
  owner === undefined
    ? "Resolving authorized scope"
    : owner.kind === "authenticated"
      ? "Authenticated account"
      : "Guest scope";

export const ProductServicePage = ({ service }: { service: DraftService }) => {
  const definition = PRODUCT_SERVICES[service] as ProductServiceDefinition;
  const [owner, setOwner] = useState<DraftOwner | undefined>(() =>
    taskDraftOwnerReady() ? currentTaskDraftOwner() : undefined,
  );
  const [activeSection, setActiveSection] = useState(definition.sections[0].id);
  const [draft, setDraft] = useState<TaskDraft | undefined>();
  const [notice, setNotice] = useState("");

  const loadDraft = useCallback(
    (draftOwner: DraftOwner) =>
      setDraft(activeTaskDraft(draftOwner, service, currentTaskDraftScope())),
    [service],
  );

  useEffect(() => {
    let active = true;
    const initialize = async () => {
      try {
        const response = await fetch("/api/chat");
        if (!response.ok) {
          if (active) {
            setNotice(
              "The authorized account scope is unavailable. Draft reads and mutations are disabled.",
            );
          }
          return;
        }
        const body = (await response.json()) as { user?: unknown };
        const nextOwner = draftOwnerFromUser(body.user);
        if (!active) return;
        configureTaskDraftOwner(nextOwner);
        setOwner(nextOwner);
        loadDraft(nextOwner);
      } catch {
        if (active) {
          setNotice(
            "Account verification is unavailable. Draft reads and mutations are disabled.",
          );
        }
      }
    };
    void initialize();
    const draftChanged = () => {
      if (taskDraftOwnerReady()) loadDraft(currentTaskDraftOwner());
    };
    const storageChanged = (event: StorageEvent) => {
      if (event.key?.startsWith("obarito:task-drafts")) draftChanged();
    };
    window.addEventListener("obarito-task-draft-changed", draftChanged);
    window.addEventListener("storage", storageChanged);
    return () => {
      active = false;
      window.removeEventListener("obarito-task-draft-changed", draftChanged);
      window.removeEventListener("storage", storageChanged);
    };
  }, [loadDraft, service]);

  const selectedSection = useMemo(
    () =>
      definition.sections.find((section) => section.id === activeSection) ??
      definition.sections[0],
    [activeSection, definition.sections],
  );

  const updateDraft = (next: TaskDraft) => {
    setDraft(next);
    configureTaskDraftOwner(next.owner);
    configureTaskDraftScope({
      ...(next.activeOrganizationId
        ? { activeOrganizationId: next.activeOrganizationId }
        : {}),
      ...(next.activeWorkspaceId
        ? { activeWorkspaceId: next.activeWorkspaceId }
        : {}),
    });
  };

  const startDraft = async () => {
    if (!owner) {
      setNotice(
        "The authorized account scope is still resolving. No draft was created.",
      );
      return;
    }
    try {
      updateDraft(
        await saveTaskDraft(
          createTaskDraft({
            owner,
            action: definition.draftAction,
            ...currentTaskDraftScope(),
          }),
        ),
      );
      setNotice("");
    } catch (error) {
      setNotice(errorMessage(error));
    }
  };

  return (
    <main className="min-h-dvh bg-[#fff9fb] text-[#3d1824]">
      <header className="border-b border-[#ead8dd] bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <a
            href="/"
            className="flex items-center gap-2 rounded-lg focus-visible:ring-2 focus-visible:ring-[#a84c69] focus-visible:outline-none"
          >
            <img
              src="/obarito/mark.svg"
              alt=""
              className="size-8"
              aria-hidden="true"
            />
            <span className="text-sm font-semibold tracking-[0.12em] text-[#5c1a2d]">
              OBARITO
            </span>
          </a>
          <nav
            className="order-3 flex w-full gap-2 overflow-x-auto sm:order-2 sm:w-auto"
            aria-label="OBARITO product services"
          >
            {(["business", "government", "trust", "workspace"] as const).map(
              (item) => (
                <a
                  key={item}
                  href={`/${item}`}
                  aria-current={service === item ? "page" : undefined}
                  className={`shrink-0 rounded-full px-3 py-1.5 text-sm ${
                    service === item
                      ? "bg-[#7d1f3b] text-white"
                      : "text-[#71545e] hover:bg-[#f7edf0]"
                  }`}
                >
                  {item[0].toUpperCase()}
                  {item.slice(1)}
                </a>
              ),
            )}
          </nav>
          <a
            href="/"
            className="order-2 rounded-full border border-[#d9adb9] px-3 py-1.5 text-sm font-medium text-[#7d1f3b] sm:order-3"
            onClick={() =>
              window.localStorage.setItem(
                "obarito-presentation",
                "conversation",
              )
            }
          >
            Continue in Conversation
          </a>
        </div>
      </header>

      <div className="mx-auto grid max-w-7xl gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[240px_minmax(0,1fr)] lg:py-8">
        <aside className="min-w-0">
          <div className="rounded-2xl border border-[#ead8dd] bg-white p-4">
            <p className="text-xs font-semibold tracking-[0.14em] text-[#a47784] uppercase">
              {ownerLabel(owner)}
            </p>
            <h1 className="mt-2 text-2xl font-semibold">{definition.title}</h1>
            <p className="mt-2 text-sm leading-6 text-[#71545e]">
              {definition.description}
            </p>
            <nav
              className="mt-5 grid gap-1"
              aria-label={`${definition.title} sections`}
            >
              {definition.sections.map((section) => (
                <button
                  key={section.id}
                  type="button"
                  aria-current={
                    activeSection === section.id ? "page" : undefined
                  }
                  className={`rounded-xl px-3 py-2 text-left text-sm ${
                    activeSection === section.id
                      ? "bg-[#f7edf0] font-semibold text-[#7d1f3b]"
                      : "text-[#71545e] hover:bg-[#fff7f9]"
                  }`}
                  onClick={() => setActiveSection(section.id)}
                >
                  {section.title}
                </button>
              ))}
            </nav>
          </div>
        </aside>

        <div className="min-w-0 space-y-6">
          {notice && (
            <p
              className="rounded-xl border border-[#ead8dd] bg-white p-3 text-sm text-[#71545e]"
              role="status"
            >
              {notice}
            </p>
          )}
          {owner ? (
            <ServiceRecords
              definition={definition}
              section={selectedSection}
              draft={draft}
              onDraftChange={updateDraft}
            />
          ) : (
            <p
              className="rounded-2xl border border-[#ead8dd] bg-white p-4 text-sm text-[#71545e]"
              role="status"
            >
              Resolving the authorized account before reading service records or
              drafts.
            </p>
          )}

          {draft ? (
            <DraftEditor
              key={`${draft.id}:${
                draft.state === "executing"
                  ? draft.execution?.id
                  : draft.revision
              }`}
              draft={draft}
              onDraftChange={updateDraft}
            />
          ) : (
            <section className="rounded-2xl border border-dashed border-[#d9adb9] bg-white p-5">
              <h2 className="text-lg font-semibold">
                Start the same workflow used in conversation
              </h2>
              <p className="mt-2 text-sm text-[#71545e]">
                A draft is stored only in this authorized account scope until
                the exact version is confirmed and submitted once.
              </p>
              <button
                type="button"
                className={`${primaryButton} mt-4`}
                disabled={!owner}
                onClick={() => void startDraft()}
              >
                {getTaskDraftDefinition(definition.draftAction)?.title ??
                  "Start draft"}
              </button>
            </section>
          )}

          {service === "workspace" && draft && (
            <WorkspaceSourceFinder draft={draft} onDraftChange={updateDraft} />
          )}
        </div>
      </div>
    </main>
  );
};
