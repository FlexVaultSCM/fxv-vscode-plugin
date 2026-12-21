import { describe, expect, it } from 'vitest';

import type { BranchInfo } from '../../cli/branchTypes';
import {
  branchContextValue,
  branchDescription,
  branchFilterDescription,
  branchHead,
  sortBranches,
} from '../../providers/branchItems';

function info(overrides: Partial<BranchInfo> & { branch: string }): BranchInfo {
  return {
    branch_unique_id: overrides.branch,
    branch_type: 'user',
    local_only: false,
    retired: false,
    ...overrides,
  } as BranchInfo;
}

describe('branchItems', () => {
  it('prefers the draft head over the published head', () => {
    expect(branchHead(info({ branch: 'a', published_head: 'a.1', draft_head: 'a.1.2' }))).toBe(
      'a.1.2',
    );
    expect(branchHead(info({ branch: 'a', published_head: 'a.1' }))).toBe('a.1');
    expect(branchHead(info({ branch: 'a' }))).toBeUndefined();
  });

  it('sorts current, then global, then user, retired last in each group', () => {
    const sorted = sortBranches(
      [
        info({ branch: 'tester/z' }),
        info({ branch: 'tester/old', retired: true }),
        info({ branch: 'rel', branch_type: 'global', retired: true }),
        info({ branch: 'main', branch_type: 'global' }),
        info({ branch: 'tester/a' }),
        info({ branch: 'feat', branch_type: 'global' }),
      ],
      'tester/z',
    );
    expect(sorted.map((e) => e.branch.branch)).toEqual([
      'tester/z',
      'feat',
      'main',
      'rel',
      'tester/a',
      'tester/old',
    ]);
    expect(sorted[0]?.isCurrent).toBe(true);
    expect(sorted[1]?.isCurrent).toBe(false);
  });

  it('describes heads and state tags', () => {
    const [current] = sortBranches([info({ branch: 'main', published_head: 'main.3' })], 'main');
    expect(branchDescription(current!)).toBe('main.3 (current)');
    const [retired] = sortBranches(
      [info({ branch: 'x', retired: true, local_only: true })],
      undefined,
    );
    expect(branchDescription(retired!)).toBe('(retired, local only)');
  });

  it('builds context values the menus match on', () => {
    const [a] = sortBranches([info({ branch: 'main' })], 'main');
    const [b] = sortBranches([info({ branch: 'x' })], 'main');
    const [c] = sortBranches([info({ branch: 'y', retired: true })], 'main');
    expect(branchContextValue(a!)).toBe('flexvaultBranch.active.current');
    expect(branchContextValue(b!)).toBe('flexvaultBranch.active');
    expect(branchContextValue(c!)).toBe('flexvaultBranch.retired');
  });

  it('describes the filter', () => {
    expect(branchFilterDescription({ mineOnly: false, showRetired: false })).toBe('');
    expect(branchFilterDescription({ mineOnly: true, showRetired: true })).toBe(
      'Mine, With Retired',
    );
  });
});
