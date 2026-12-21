import { describe, expect, it } from 'vitest';

import type { EditEntry, EditsPayload } from '../../cli/editsTypes';
import { otherEditsFromPayload } from '../../scm/otherEditsItems';

function edit(overrides: Partial<EditEntry> & { path: string }): EditEntry {
  return {
    kind: 'at',
    workspace_id: 'w1',
    workspace_stale: false,
    branch_retired: false,
    revision_stale: false,
    ...overrides,
  };
}

function payload(edits: EditEntry[]): EditsPayload {
  return { shared: true, unread: [], patterns: [{ pattern: '**', base: '', edits }] };
}

describe('otherEditsFromPayload', () => {
  it('returns nothing when no other workspace edits', () => {
    expect(otherEditsFromPayload(payload([]))).toEqual([]);
  });

  it('merges workspaces editing the same path into one tooltip', () => {
    const result = otherEditsFromPayload(
      payload([
        edit({ path: 'Content/a.uasset', user: 'alice', workspace_name: 'desk', branch: 'main' }),
        edit({ path: 'Content/a.uasset', user: 'bob', workspace_id: 'w2', revision_stale: true }),
      ]),
    );
    expect(result).toEqual([
      {
        path: 'Content/a.uasset',
        tooltip: 'Also edited by alice in desk on main\nAlso edited by bob (may be out of date)',
        propagate: false,
      },
    ]);
  });

  it('propagates directory-level edits and normalizes separators', () => {
    const result = otherEditsFromPayload(
      payload([
        edit({ path: 'Content\\Maps', kind: 'covering', user: 'alice' }),
        edit({ path: 'Source', files: 3, user: 'bob', branch: 'old', branch_retired: true }),
      ]),
    );
    expect(result.map((r) => [r.path, r.propagate])).toEqual([
      ['Content/Maps', true],
      ['Source', true],
    ]);
    expect(result[1]?.tooltip).toBe('Also edited by bob on old (retired)');
  });
});
