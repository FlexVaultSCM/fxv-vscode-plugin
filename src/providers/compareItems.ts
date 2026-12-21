import type { DiffPayload } from '../cli/diffTypes';

/**
 * Pure helpers for the Compare view, kept free of `vscode` so they can be
 * tested without the editor host.
 */

export interface Comparison {
  /** Revision spec of the base side, e.g. `main.4`. */
  readonly left: string;
  /** Revision spec of the other side, e.g. `alice/feat.2.1`. */
  readonly right: string;
  readonly leftName: string;
  readonly rightName: string;
}

export interface CompareFileElement {
  readonly kind: 'compareFile';
  readonly path: string;
  readonly action: 'added' | 'modified' | 'deleted';
  readonly comparison: Comparison;
}

export function compareFilesFromDiff(
  payload: DiffPayload,
  comparison: Comparison,
): CompareFileElement[] {
  return [...payload.files]
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((f) => ({ kind: 'compareFile', path: f.path, action: f.action, comparison }));
}

export function comparisonDescription(comparison: Comparison): string {
  return `${comparison.leftName} ↔ ${comparison.rightName}`;
}

export function compareSummary(payload: DiffPayload): string {
  const s = payload.summary;
  if (s.total_changed === 0) {
    return 'No differences';
  }
  return `${s.total_changed} changed: ${s.added} added, ${s.modified} modified, ${s.deleted} deleted`;
}
