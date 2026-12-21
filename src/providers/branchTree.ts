import * as vscode from 'vscode';

import type { FxvCommands } from '../cli/commands';
import type { Logger } from '../cli/logger';
import type { StatusPayload } from '../cli/types.generated';
import {
  branchContextValue,
  branchDescription,
  type BranchElement,
  type BranchFilter,
  branchTooltip,
  DEFAULT_BRANCH_FILTER,
  sortBranches,
} from './branchItems';

/**
 * TreeDataProvider for the Branches view: one leaf per `branch list` entry.
 * The current branch is read from the same refresh's status, so the marker
 * matches the list it is drawn on.
 */
export class BranchTreeProvider
  implements vscode.TreeDataProvider<BranchElement>, vscode.Disposable
{
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<BranchElement | undefined>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;
  private filter: BranchFilter;

  constructor(
    private readonly fxv: FxvCommands,
    private readonly log?: Logger,
    initialFilter: BranchFilter = DEFAULT_BRANCH_FILTER,
    /** The status the extension already holds, which names the current branch. */
    private readonly cachedStatus: () => StatusPayload | undefined = () => undefined,
  ) {
    this.filter = initialFilter;
  }

  dispose(): void {
    this._onDidChangeTreeData.dispose();
  }

  getFilter(): BranchFilter {
    return this.filter;
  }

  setFilter(filter: BranchFilter): void {
    if (
      filter.showRetired !== this.filter.showRetired ||
      filter.mineOnly !== this.filter.mineOnly
    ) {
      this.filter = filter;
      this.refresh();
    }
  }

  refresh(): void {
    this._onDidChangeTreeData.fire(undefined);
  }

  async getChildren(element?: BranchElement): Promise<BranchElement[]> {
    if (element) {
      return [];
    }
    const cached = this.cachedStatus();
    const [listResult, statusResult] = await Promise.all([
      this.fxv.branchList({
        // --mine and --all are exclusive views of the same list.
        ...(this.filter.mineOnly ? { mine: true } : { all: true }),
        includeRetired: this.filter.showRetired,
      }),
      cached
        ? Promise.resolve({ ok: true as const, payload: cached, text: '' })
        : this.fxv.status({ skipRemoteUpdate: true, skipScan: true }),
    ]);
    if (!listResult.ok) {
      this.log?.error(`Failed to list FlexVault branches: ${listResult.message}`);
      return [];
    }
    const current = statusResult.ok ? statusResult.payload.current_branch : undefined;
    return sortBranches(listResult.payload.branches, current);
  }

  getTreeItem(element: BranchElement): vscode.TreeItem {
    const item = new vscode.TreeItem(element.branch.branch, vscode.TreeItemCollapsibleState.None);
    item.id = element.branch.branch_unique_id;
    item.description = branchDescription(element);
    item.tooltip = branchTooltip(element);
    item.contextValue = branchContextValue(element);
    item.iconPath = element.isCurrent
      ? new vscode.ThemeIcon(
          'check',
          new vscode.ThemeColor('gitDecoration.addedResourceForeground'),
        )
      : element.branch.retired
        ? new vscode.ThemeIcon('archive', new vscode.ThemeColor('disabledForeground'))
        : new vscode.ThemeIcon(element.branch.branch_type === 'global' ? 'repo' : 'git-branch');
    return item;
  }
}
