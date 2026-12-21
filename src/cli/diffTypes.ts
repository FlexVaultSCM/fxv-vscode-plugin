/**
 * Hand-written subset of the `fxv diff --format json` payload (message kind
 * `diff`). Hunks are omitted: the Compare view only lists files and opens
 * each pair in the editor's own diff.
 */
export interface DiffSummary {
  total_changed: number;
  added: number;
  modified: number;
  deleted: number;
}

export interface DiffFileEntry {
  path: string;
  action: 'added' | 'modified' | 'deleted';
  content_kind?: string;
}

export interface DiffPayload {
  base_revision?: string;
  target_revision?: string;
  summary: DiffSummary;
  files: DiffFileEntry[];
}
