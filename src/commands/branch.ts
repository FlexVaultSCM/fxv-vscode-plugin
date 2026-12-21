import * as vscode from 'vscode';

import type { BranchInfo } from '../cli/branchTypes';
import { branchFilterDescription } from '../providers/branchItems';

import { assertSafeToMutate } from '../state/safetyGuards';
import { withMutationProgress } from '../ui/progress';
import { handleCommandFailure } from './errorHandler';
import type { CommandContext } from './types';

export async function branchSwitchCommand(
  ctx: CommandContext,
  targetBranch?: unknown,
): Promise<void> {
  if (!ctx.rootUri) {
    void vscode.window.showErrorMessage('No FlexVault workspace is currently open.');
    return;
  }

  const safe = await assertSafeToMutate({ rootUri: ctx.rootUri });
  if (!safe) {
    return;
  }

  let branchName =
    typeof targetBranch === 'string' && targetBranch.trim().length > 0
      ? targetBranch.trim()
      : undefined;

  if (!branchName) {
    const listResult = await ctx.fxv.branchList({ all: true });
    if (!listResult.ok) {
      handleCommandFailure('Branch List', listResult, ctx, () =>
        branchSwitchCommand(ctx, targetBranch),
      );
      return;
    }

    const branches = listResult.payload.branches;
    const currentBranch = ctx.statusCache?.status?.current_branch;

    interface BranchPickItem extends vscode.QuickPickItem {
      readonly branchName?: string;
      readonly isCreateNew?: boolean;
    }

    const items: BranchPickItem[] = [
      {
        label: '$(plus) Create new branch...',
        description: '',
        detail: 'Create a new branch from current state',
        isCreateNew: true,
      },
    ];

    for (const b of branches) {
      const isCurrent = b.branch === currentBranch;
      const tags: string[] = [];
      if (isCurrent) {
        tags.push('current');
      }
      if (b.retired) {
        tags.push('retired');
      }
      if (b.local_only) {
        tags.push('local only');
      }
      if (b.owner && b.branch_type === 'user') {
        tags.push(`owner: ${b.owner}`);
      }

      const description = tags.length > 0 ? `(${tags.join(', ')})` : '';
      const head = b.draft_head ?? b.published_head;
      const detail = head ? `Head revision: ${head}` : 'No revisions published yet';

      items.push({
        label: isCurrent ? `$(check) ${b.branch}` : `$(git-branch) ${b.branch}`,
        description,
        detail,
        branchName: b.branch,
      });
    }

    const selected = await vscode.window.showQuickPick(items, {
      placeHolder: 'Select a branch to switch to',
      matchOnDescription: true,
      matchOnDetail: true,
    });

    if (!selected) {
      return;
    }

    if (selected.isCreateNew) {
      await branchNewCommand(ctx);
      return;
    }

    if (selected.branchName === currentBranch) {
      if (currentBranch) {
        void vscode.window.showInformationMessage(`Already on branch '${currentBranch}'.`);
      }
      return;
    }

    branchName = selected.branchName;
  }

  const result = await withMutationProgress(`Switching to branch '${branchName}'...`, async () => {
    return await ctx.fxv.branchSwitch(branchName!);
  });

  if (!result.ok) {
    handleCommandFailure('Branch Switch', result, ctx, () =>
      branchSwitchCommand(ctx, targetBranch),
    );
    return;
  }

  const conflicts = result.payload.conflicted_files;
  if (conflicts && conflicts.length > 0) {
    void vscode.window.showWarningMessage(
      `Switched to branch '${branchName}'. Switch completed with ${conflicts.length} conflict${conflicts.length === 1 ? '' : 's'}. Please resolve them in the Conflicts group.`,
    );
  } else {
    void vscode.window.showInformationMessage(
      `Switched to branch '${branchName}' (${result.payload.target_revision}).`,
    );
  }

  await ctx.statusCache?.refresh({ skipRemoteUpdate: false });
}

export async function branchNewCommand(
  ctx: CommandContext,
  suggestedName?: unknown,
): Promise<void> {
  if (!ctx.rootUri) {
    void vscode.window.showErrorMessage('No FlexVault workspace is currently open.');
    return;
  }

  const safe = await assertSafeToMutate({ rootUri: ctx.rootUri });
  if (!safe) {
    return;
  }

  let name =
    typeof suggestedName === 'string' && suggestedName.trim().length > 0
      ? suggestedName.trim()
      : undefined;

  if (!name) {
    const input = await vscode.window.showInputBox({
      prompt: 'Enter new branch name',
      placeHolder: 'feature-name',
      validateInput: (val) => {
        const trimmed = val.trim();
        if (trimmed.length === 0) {
          return 'Branch name cannot be empty.';
        }
        if (!/^[a-zA-Z0-9_\- ]+$/.test(trimmed)) {
          return 'Branch name can only contain letters, digits, underscores, dashes, and spaces.';
        }
        return null;
      },
    });

    if (!input || input.trim().length === 0) {
      return;
    }

    name = input.trim();
  }

  const result = await withMutationProgress(`Creating branch '${name}'...`, async () => {
    return await ctx.fxv.branchNew({ name });
  });

  if (!result.ok) {
    handleCommandFailure('Branch New', result, ctx, () => branchNewCommand(ctx, suggestedName));
    return;
  }

  void vscode.window.showInformationMessage(
    `Created branch '${result.payload.branch}' at ${result.payload.revision}. Workspace is now on '${result.payload.branch}'.`,
  );

  await ctx.statusCache?.refresh({ skipRemoteUpdate: false });
}

/** Accepts a Branches view element or a bare branch name. */
export function branchFromArg(arg: unknown): BranchInfo | undefined {
  if (typeof arg === 'object' && arg !== null && 'branch' in arg) {
    const inner = (arg as { branch: unknown }).branch;
    if (typeof inner === 'object' && inner !== null && 'branch_type' in inner) {
      return inner as BranchInfo;
    }
  }
  return undefined;
}

async function pickBranch(
  ctx: CommandContext,
  placeHolder: string,
  predicate: (b: BranchInfo) => boolean,
): Promise<BranchInfo | undefined> {
  const listResult = await ctx.fxv.branchList({ all: true, includeRetired: true });
  if (!listResult.ok) {
    handleCommandFailure('Branch List', listResult, ctx);
    return undefined;
  }
  const candidates = listResult.payload.branches.filter(predicate);
  if (candidates.length === 0) {
    void vscode.window.showInformationMessage('No branches to choose from.');
    return undefined;
  }
  const picked = await vscode.window.showQuickPick(
    candidates.map((b) => ({
      label: b.branch,
      description: b.branch_type === 'global' ? 'global' : `owner: ${b.owner ?? 'unknown'}`,
      branch: b,
    })),
    { placeHolder },
  );
  return picked?.branch;
}

export async function branchSwitchToCommand(ctx: CommandContext, arg: unknown): Promise<void> {
  const branch = branchFromArg(arg);
  await branchSwitchCommand(ctx, branch?.branch);
}

export async function branchCopyNameCommand(_ctx: CommandContext, arg: unknown): Promise<void> {
  const branch = branchFromArg(arg);
  if (!branch) {
    return;
  }
  await vscode.env.clipboard.writeText(branch.branch);
  void vscode.window.showInformationMessage(`Copied ${branch.branch} to the clipboard.`);
}

export async function branchRetireCommand(ctx: CommandContext, arg: unknown): Promise<void> {
  if (!ctx.rootUri) {
    void vscode.window.showErrorMessage('No FlexVault workspace is currently open.');
    return;
  }
  const safe = await assertSafeToMutate({ rootUri: ctx.rootUri });
  if (!safe) {
    return;
  }
  const branch =
    branchFromArg(arg) ?? (await pickBranch(ctx, 'Select a branch to retire', (b) => !b.retired));
  if (!branch) {
    return;
  }
  // fxv lets you retire the branch you are on, which leaves the workspace on
  // a branch that refuses publishes. Switch away first instead.
  const status = await ctx.fxv.status({ skipRemoteUpdate: true, skipScan: true });
  if (status.ok && status.payload.current_branch === branch.branch) {
    void vscode.window.showErrorMessage(
      `'${branch.branch}' is the current branch. Switch to another branch before retiring it.`,
    );
    return;
  }
  const isGlobal = branch.branch_type === 'global';
  const detail = isGlobal
    ? `'${branch.branch}' is a global branch. Retiring it hides it from everyone and blocks publishes to it. Its history stays readable and it can be restored.`
    : `Retiring hides '${branch.branch}' from listings and blocks publishes to it. Its history stays readable and it can be restored.`;
  const confirm = await vscode.window.showWarningMessage(
    `Retire branch '${branch.branch}'?`,
    { modal: true, detail },
    'Retire',
  );
  if (confirm !== 'Retire') {
    return;
  }
  const result = await withMutationProgress(`Retiring branch '${branch.branch}'...`, () =>
    ctx.fxv.branchRetire(branch.branch, isGlobal),
  );
  if (!result.ok) {
    handleCommandFailure('Branch Retire', result, ctx, () => branchRetireCommand(ctx, arg));
    return;
  }
  void vscode.window.showInformationMessage(
    result.payload.changed
      ? `Retired branch '${result.payload.branch}'.`
      : `Branch '${result.payload.branch}' was already retired.`,
  );
  ctx.branchProvider?.refresh();
}

export async function branchRestoreCommand(ctx: CommandContext, arg: unknown): Promise<void> {
  if (!ctx.rootUri) {
    void vscode.window.showErrorMessage('No FlexVault workspace is currently open.');
    return;
  }
  const safe = await assertSafeToMutate({ rootUri: ctx.rootUri });
  if (!safe) {
    return;
  }
  const branch =
    branchFromArg(arg) ?? (await pickBranch(ctx, 'Select a branch to restore', (b) => b.retired));
  if (!branch) {
    return;
  }
  const result = await withMutationProgress(`Restoring branch '${branch.branch}'...`, () =>
    ctx.fxv.branchRestore(branch.branch),
  );
  if (!result.ok) {
    handleCommandFailure('Branch Restore', result, ctx, () => branchRestoreCommand(ctx, arg));
    return;
  }
  void vscode.window.showInformationMessage(
    result.payload.changed
      ? `Restored branch '${result.payload.branch}'.`
      : `Branch '${result.payload.branch}' was not retired.`,
  );
  ctx.branchProvider?.refresh();
}

export async function branchRenameCommand(ctx: CommandContext, arg: unknown): Promise<void> {
  if (!ctx.rootUri) {
    void vscode.window.showErrorMessage('No FlexVault workspace is currently open.');
    return;
  }
  const safe = await assertSafeToMutate({ rootUri: ctx.rootUri });
  if (!safe) {
    return;
  }
  const branch =
    branchFromArg(arg) ?? (await pickBranch(ctx, 'Select a branch to rename', (b) => !b.retired));
  if (!branch) {
    return;
  }
  // A user branch's name carries its owner prefix; offer only the part after it.
  const ownerPrefix = branch.branch_type === 'user' && branch.owner ? `${branch.owner}/` : '';
  const shortName = branch.branch.startsWith(ownerPrefix)
    ? branch.branch.slice(ownerPrefix.length)
    : branch.branch;
  const input = await vscode.window.showInputBox({
    prompt: `New name for '${branch.branch}'`,
    value: shortName,
    validateInput: (val) => {
      const trimmed = val.trim();
      if (trimmed.length === 0) {
        return 'Branch name cannot be empty.';
      }
      if (trimmed === shortName) {
        return 'Enter a different name.';
      }
      return null;
    },
  });
  if (!input || input.trim().length === 0) {
    return;
  }
  const newName = input.trim();
  const isGlobal = branch.branch_type === 'global';
  if (isGlobal) {
    const confirm = await vscode.window.showWarningMessage(
      `Rename global branch '${branch.branch}' to '${newName}'?`,
      {
        modal: true,
        detail:
          'Everyone refers to a global branch by name, so this changes it for every workspace.',
      },
      'Rename',
    );
    if (confirm !== 'Rename') {
      return;
    }
  }
  const result = await withMutationProgress(`Renaming branch '${branch.branch}'...`, () =>
    ctx.fxv.branchRename(branch.branch, newName, isGlobal),
  );
  if (!result.ok) {
    handleCommandFailure('Branch Rename', result, ctx, () => branchRenameCommand(ctx, arg));
    return;
  }
  void vscode.window.showInformationMessage(
    `Renamed '${result.payload.previous_branch}' to '${result.payload.branch}'.`,
  );
  ctx.branchProvider?.refresh();
  await ctx.statusCache?.refresh({ skipRemoteUpdate: true });
}

export async function branchFilterCommand(ctx: CommandContext): Promise<void> {
  const provider = ctx.branchProvider;
  if (!provider) {
    return;
  }
  const current = provider.getFilter();
  const items = [
    { label: 'Only my branches', key: 'mineOnly' as const, picked: current.mineOnly },
    { label: 'Show retired branches', key: 'showRetired' as const, picked: current.showRetired },
  ];
  const picked = await vscode.window.showQuickPick(items, {
    canPickMany: true,
    placeHolder: 'Filter the Branches view',
  });
  if (!picked) {
    return;
  }
  const filter = {
    mineOnly: picked.some((p) => p.key === 'mineOnly'),
    showRetired: picked.some((p) => p.key === 'showRetired'),
  };
  provider.setFilter(filter);
  if (ctx.branchTreeView) {
    ctx.branchTreeView.description = branchFilterDescription(filter);
  }
}
