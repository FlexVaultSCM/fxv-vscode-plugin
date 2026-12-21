import * as path from 'path';

import * as vscode from 'vscode';

import type { FxvCommands } from '../cli/commands';
import type { Logger } from '../cli/logger';
import { getChangeKindThemeColorId, getChangeKindTooltip } from '../scm/resources';
import {
  compareFilesFromDiff,
  type CompareFileElement,
  type Comparison,
  compareSummary,
  comparisonDescription,
} from './compareItems';

const ACTION_ICON: Record<CompareFileElement['action'], string> = {
  added: 'diff-added',
  modified: 'diff-modified',
  deleted: 'diff-removed',
};

/**
 * TreeDataProvider for the Compare view: the files that differ between two
 * branch heads, from `fxv diff '**' <left>,<right>`. Empty until a
 * comparison is set; each leaf opens the pair in the editor's diff.
 */
export class CompareTreeProvider
  implements vscode.TreeDataProvider<CompareFileElement>, vscode.Disposable
{
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<CompareFileElement | undefined>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;
  private comparison: Comparison | undefined;
  private view: vscode.TreeView<CompareFileElement> | undefined;

  constructor(
    private readonly fxv: FxvCommands,
    private readonly onComparingChanged: (comparing: boolean) => void,
    private readonly log?: Logger,
  ) {}

  dispose(): void {
    this._onDidChangeTreeData.dispose();
  }

  attachView(view: vscode.TreeView<CompareFileElement>): void {
    this.view = view;
  }

  getComparison(): Comparison | undefined {
    return this.comparison;
  }

  setComparison(comparison: Comparison | undefined): void {
    this.comparison = comparison;
    if (this.view) {
      this.view.description = comparison ? comparisonDescription(comparison) : '';
      this.view.message = '';
    }
    this.onComparingChanged(comparison !== undefined);
    this.refresh();
  }

  refresh(): void {
    this._onDidChangeTreeData.fire(undefined);
  }

  async getChildren(element?: CompareFileElement): Promise<CompareFileElement[]> {
    if (element || !this.comparison) {
      return [];
    }
    const comparison = this.comparison;
    const result = await this.fxv.diffRevisions(comparison.left, comparison.right);
    if (this.comparison !== comparison) {
      return [];
    }
    if (!result.ok) {
      this.log?.error(
        `Failed to compare ${comparison.left} with ${comparison.right}: ${result.message}`,
      );
      if (this.view) {
        this.view.message = `Comparison failed: ${result.message}`;
      }
      return [];
    }
    if (this.view) {
      this.view.message = `${comparison.left} ↔ ${comparison.right}. ${compareSummary(result.payload)}`;
    }
    return compareFilesFromDiff(result.payload, comparison);
  }

  getTreeItem(element: CompareFileElement): vscode.TreeItem {
    const item = new vscode.TreeItem(
      path.basename(element.path),
      vscode.TreeItemCollapsibleState.None,
    );
    item.id = element.path;
    const dir = path.posix.dirname(element.path);
    item.description = dir === '.' ? '' : dir;
    item.tooltip = `${element.path} · ${getChangeKindTooltip(element.action)}`;
    item.contextValue = 'flexvaultCompareFile';
    item.iconPath = new vscode.ThemeIcon(
      ACTION_ICON[element.action],
      new vscode.ThemeColor(getChangeKindThemeColorId(element.action)),
    );
    item.command = {
      command: 'flexvault.compareOpenFile',
      title: 'Open Diff',
      arguments: [element],
    };
    return item;
  }
}
