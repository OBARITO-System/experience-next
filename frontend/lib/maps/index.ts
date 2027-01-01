import type { MapSearchRecord } from "./model.ts";

export type GeographicIndexChange = {
  upsert: MapSearchRecord[];
  withdrawnIds: string[];
};

export class GeographicSearchIndex {
  private readonly records = new Map<string, MapSearchRecord>();

  replace(records: readonly MapSearchRecord[]) {
    this.records.clear();
    for (const record of records) this.records.set(record.id, record);
  }

  apply(change: GeographicIndexChange) {
    for (const id of change.withdrawnIds) this.records.delete(id);
    for (const record of change.upsert) {
      const current = this.records.get(record.id);
      if (!current || current.revisionId !== record.revisionId) {
        this.records.set(record.id, record);
      }
    }
  }

  snapshot() {
    return [...this.records.values()];
  }
}
