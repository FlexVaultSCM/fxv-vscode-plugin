import type { BranchInfo } from '../cli/branchTypes';

/**
 * Pure helpers for the Branches view, kept free of `vscode` so they can be
 * tested without the editor host.
 */

export interface BranchFilter {
  /** Include retired branches, which `branch list` hides by default. */
  readonly showRetired: boolean;
  /** Only branches owned by the logged-in user (`branch list --mine`). */
  readonly mineOnly: boolean;
}

export const DEFAULT_BRANCH_FILTER: BranchFilter = { showRetired: false, mineOnly: false };

export interface BranchElement {
  readonly kind: 'branch';
  readonly branch: BranchInfo;
  readonly isCurrent: boolean;
}

/** The head a branch would be compared or switched at: its draft head when it has one. */
export function branchHead(branch: BranchInfo): string | undefined {
  return branch.draft_head ?? branch.published_head;
}

/**
 * The current branch first, then global branches, then user branches, each
 * group by name. Retired branches sort after the rest of their group.
 */
export function sortBranches(
  branches: readonly BranchInfo[],
  currentBranch: string | undefined,
): BranchElement[] {
  const rank = (b: BranchInfo): number =>
    (b.branch === currentBranch ? 0 : b.branch_type === 'global' ? 1 : 2) * 2 + (b.retired ? 1 : 0);
  return [...branches]
    .sort((a, b) => rank(a) - rank(b) || a.branch.localeCompare(b.branch))
    .map((branch) => ({ kind: 'branch', branch, isCurrent: branch.branch === currentBranch }));
}

export function branchDescription(element: BranchElement): string {
  const tags: string[] = [];
  if (element.isCurrent) {
    tags.push('current');
  }
  if (element.branch.retired) {
    tags.push('retired');
  }
  if (element.branch.local_only) {
    tags.push('local only');
  }
  const head = branchHead(element.branch);
  return [head, tags.length > 0 ? `(${tags.join(', ')})` : undefined]
    .filter((part): part is string => part !== undefined)
    .join(' ');
}

export function branchTooltip(element: BranchElement): string {
  const b = element.branch;
  const lines = [
    b.branch,
    b.branch_type === 'global' ? 'Global branch' : `User branch owned by ${b.owner ?? 'unknown'}`,
  ];
  lines.push(b.published_head ? `Published head: ${b.published_head}` : 'Nothing published yet');
  if (b.draft_head) {
    lines.push(`Draft head: ${b.draft_head}`);
  }
  if (b.retired) {
    lines.push('Retired: hidden from listings and closed to publishes');
  }
  if (b.local_only) {
    lines.push('Local to this workspace until published');
  }
  return lines.join('\n');
}

/**
 * The context value drives which menu entries a branch gets: retire or
 * restore, and whether it can be switched to (not the current branch).
 */
export function branchContextValue(element: BranchElement): string {
  const parts = ['flexvaultBranch'];
  parts.push(element.branch.retired ? 'retired' : 'active');
  if (element.isCurrent) {
    parts.push('current');
  }
  return parts.join('.');
}

export function branchFilterDescription(filter: BranchFilter): string {
  const parts: string[] = [];
  if (filter.mineOnly) {
    parts.push('Mine');
  }
  if (filter.showRetired) {
    parts.push('With Retired');
  }
  return parts.join(', ');
}
