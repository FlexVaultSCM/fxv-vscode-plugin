import { describe, expect, it } from 'vitest';

import type { DiffPayload } from '../../cli/diffTypes';
import {
  compareFilesFromDiff,
  compareSummary,
  comparisonDescription,
} from '../../providers/compareItems';

const comparison = { left: 'main.4', right: 'feat.2.1', leftName: 'main', rightName: 'feat' };

function payload(files: DiffPayload['files']): DiffPayload {
  return {
    summary: {
      total_changed: files.length,
      added: files.filter((f) => f.action === 'added').length,
      modified: files.filter((f) => f.action === 'modified').length,
      deleted: files.filter((f) => f.action === 'deleted').length,
    },
    files,
  };
}

describe('compareItems', () => {
  it('lists files sorted by path, carrying the comparison', () => {
    const files = compareFilesFromDiff(
      payload([
        { path: 'b/z.txt', action: 'deleted' },
        { path: 'a.txt', action: 'added' },
        { path: 'b/c.txt', action: 'modified' },
      ]),
      comparison,
    );
    expect(files.map((f) => [f.path, f.action])).toEqual([
      ['a.txt', 'added'],
      ['b/c.txt', 'modified'],
      ['b/z.txt', 'deleted'],
    ]);
    expect(files[0]?.comparison).toBe(comparison);
  });

  it('summarizes the diff', () => {
    expect(compareSummary(payload([]))).toBe('No differences');
    expect(
      compareSummary(
        payload([
          { path: 'a', action: 'added' },
          { path: 'b', action: 'modified' },
        ]),
      ),
    ).toBe('2 changed: 1 added, 1 modified, 0 deleted');
  });

  it('describes the comparison by branch name', () => {
    expect(comparisonDescription(comparison)).toBe('main ↔ feat');
  });
});
