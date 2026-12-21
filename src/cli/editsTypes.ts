/**
 * Hand-written subset of the `fxv edits --format json` payload (message kind
 * `edits`): which other workspaces changed which paths in unpublished drafts.
 */
export interface EditEntry {
  path: string;
  /** `at` the path itself, `covering` an ancestor of the pattern, `below` a descendant. */
  kind: 'at' | 'covering' | 'below';
  change?: string;
  files?: number;
  workspace_id: string;
  workspace_name?: string;
  workspace_stale: boolean;
  user?: string;
  branch?: string;
  branch_retired: boolean;
  revision_stale: boolean;
}

export interface EditsPattern {
  pattern: string;
  base: string;
  edits: EditEntry[];
}

export interface EditsPayload {
  shared: boolean;
  listed_at_millis_since_epoch_utc?: number | null;
  unread: { workspace_id: string; reason: string }[];
  patterns: EditsPattern[];
}
