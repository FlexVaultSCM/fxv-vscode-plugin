import type { EditEntry, EditsPayload } from '../cli/editsTypes';

/**
 * Pure helpers for decorating files other workspaces are editing, kept free
 * of `vscode` so they can be tested without the editor host.
 */

export interface OtherEditsData {
  /** Workspace-relative path, forward slashes. */
  readonly path: string;
  readonly tooltip: string;
  /** A directory-level edit (a covering entry or an aggregated count) marks its children too. */
  readonly propagate: boolean;
}

function who(edit: EditEntry): string {
  const user = edit.user ?? 'an unknown user';
  const where = edit.workspace_name ? ` in ${edit.workspace_name}` : '';
  const branch = edit.branch ? ` on ${edit.branch}${edit.branch_retired ? ' (retired)' : ''}` : '';
  const stale = edit.workspace_stale || edit.revision_stale ? ' (may be out of date)' : '';
  return `${user}${where}${branch}${stale}`;
}

/** One entry per edited path, merging every workspace editing it into one tooltip. */
export function otherEditsFromPayload(payload: EditsPayload): OtherEditsData[] {
  const byPath = new Map<string, { edits: EditEntry[]; propagate: boolean }>();
  for (const pattern of payload.patterns) {
    for (const edit of pattern.edits) {
      const key = edit.path.replace(/\\/g, '/').replace(/^\/+/, '');
      const entry = byPath.get(key) ?? { edits: [], propagate: false };
      entry.edits.push(edit);
      entry.propagate ||= edit.kind === 'covering' || (edit.files ?? 0) > 1;
      byPath.set(key, entry);
    }
  }
  const result: OtherEditsData[] = [];
  for (const [path, entry] of byPath) {
    const lines = entry.edits.map((e) => `Also edited by ${who(e)}`);
    result.push({ path, tooltip: [...new Set(lines)].join('\n'), propagate: entry.propagate });
  }
  return result.sort((a, b) => a.path.localeCompare(b.path));
}
