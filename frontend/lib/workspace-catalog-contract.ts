export type WorkspaceCatalogSelection = {
  page?: number;
  passage?: string;
};

export type WorkspaceCatalogReference = {
  referenceId: string;
  fileId: string;
  sourceId: string;
  accountId: string;
  workspaceId: string;
  version: number;
  selection: WorkspaceCatalogSelection;
  etag: string;
  title?: string;
};

export type WorkspaceCatalogSearch = {
  clue?: string;
  content?: string;
  approximateDate?: string;
  page?: number;
  workspaceId: string;
};

export type WorkspaceCatalogSearchResult = {
  candidates: WorkspaceCatalogReference[];
  ambiguity?: {
    count: number;
    question: string;
  };
  offline?: boolean;
};

export type WorkspaceCatalogContract = {
  search: (
    query: WorkspaceCatalogSearch,
  ) => Promise<WorkspaceCatalogSearchResult>;
  attach: (input: {
    workspaceId: string;
    referenceId: string;
    selection: WorkspaceCatalogSelection;
    expectedVersion: string;
    idempotencyKey: string;
  }) => Promise<WorkspaceCatalogReference>;
  retrieve: (referenceId: string) => Promise<WorkspaceCatalogReference>;
  revoke: (input: {
    referenceId: string;
    expectedVersion: string;
    idempotencyKey: string;
  }) => Promise<void>;
};

export const WORKSPACE_CATALOG_STATUS =
  "WORKSPACE_CATALOG_REVIEW_PENDING: no local roots, file bytes, or device access are available.";

const unavailable = async (): Promise<never> => {
  throw new Error(WORKSPACE_CATALOG_STATUS);
};

export const workspaceCatalogContract: WorkspaceCatalogContract = {
  search: unavailable,
  attach: unavailable,
  retrieve: unavailable,
  revoke: unavailable,
};

