import * as path from 'path';

import * as vscode from 'vscode';

import type { BranchInfo } from '../cli/branchTypes';
import { branchHead } from '../providers/branchItems';
import type { CompareFileElement } from '../providers/compareItems';
import { toFxvUri } from '../providers/fxvUri';
import { branchFromArg } from './branch';
import { handleCommandFailure } from './errorHandler';
import type { CommandContext } from './types';

/**
 * Compares the current branch's head with another branch's head and shows
 * the differing files in the Compare view. The other branch comes from the
 * Branches view item, or a quick pick from the command palette.
 */
export async function branchCompareCommand(ctx: CommandContext, arg: unknown): Promise<void> {
  if (!ctx.compareProvider) {
    return;
  }
  const [listResult, statusResult] = await Promise.all([
    ctx.fxv.branchList({ all: true, includeRetired: true }),
    ctx.fxv.status({ skipRemoteUpdate: true, skipScan: true }),
  ]);
  if (!listResult.ok) {
    handleCommandFailure('Branch List', listResult, ctx);
    return;
  }
  if (!statusResult.ok) {
    handleCommandFailure('Status', statusResult, ctx);
    return;
  }
  const branches = listResult.payload.branches;
  const currentName = statusResult.payload.current_branch;
  const current = branches.find((b) => b.branch === currentName);
  if (!current || !branchHead(current)) {
    void vscode.window.showInformationMessage(
      `The current branch ${currentName} has no revisions to compare.`,
    );
    return;
  }

  let other: BranchInfo | undefined = branchFromArg(arg);
  if (!other) {
    const picked = await vscode.window.showQuickPick(
      branches
        .filter((b) => b.branch !== currentName && branchHead(b) !== undefined)
        .map((b) => ({ label: b.branch, description: branchHead(b) ?? '', branch: b })),
      { placeHolder: `Compare ${currentName} with...` },
    );
    other = picked?.branch;
  }
  if (!other) {
    return;
  }
  // Re-read from the fresh list so a stale tree item doesn't compare old heads.
  other = branches.find((b) => b.branch_unique_id === other!.branch_unique_id) ?? other;
  const otherHead = branchHead(other);
  if (!otherHead) {
    void vscode.window.showInformationMessage(`${other.branch} has no revisions to compare.`);
    return;
  }

  ctx.compareProvider.setComparison({
    left: branchHead(current)!,
    right: otherHead,
    leftName: current.branch,
    rightName: other.branch,
  });
  await vscode.commands.executeCommand('flexvaultCompare.focus');
}

export async function compareOpenFileCommand(
  _ctx: CommandContext,
  element: CompareFileElement,
): Promise<void> {
  if (!element) {
    return;
  }
  const { left, right } = element.comparison;
  const fileName = path.basename(element.path);
  if (element.action === 'added') {
    await vscode.window.showTextDocument(toFxvUri(element.path, right));
    return;
  }
  if (element.action === 'deleted') {
    await vscode.window.showTextDocument(toFxvUri(element.path, left));
    return;
  }
  const title = `${fileName} (${left} ↔ ${right})`;
  await vscode.commands.executeCommand(
    'vscode.diff',
    toFxvUri(element.path, left),
    toFxvUri(element.path, right),
    title,
  );
}

export function compareSwapCommand(ctx: CommandContext): void {
  const c = ctx.compareProvider?.getComparison();
  if (!c) {
    return;
  }
  ctx.compareProvider!.setComparison({
    left: c.right,
    right: c.left,
    leftName: c.rightName,
    rightName: c.leftName,
  });
}

export function compareClearCommand(ctx: CommandContext): void {
  ctx.compareProvider?.setComparison(undefined);
}
