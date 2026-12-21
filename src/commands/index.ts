import * as vscode from 'vscode';

import { loginCommand, logoutCommand } from './auth';
import {
  branchCopyNameCommand,
  branchFilterCommand,
  branchNewCommand,
  branchRenameCommand,
  branchRestoreCommand,
  branchRetireCommand,
  branchSwitchCommand,
  branchSwitchToCommand,
} from './branch';
import { clearCacheCommand, diffAgainstBaseCommand } from './diff';
import { gotoCommand } from './goto';
import {
  historyCopyRevisionCommand,
  historyFilterCommand,
  historyGotoRevisionCommand,
  historyOpenChangeCommand,
  historyShowChangesCommand,
} from './history';
import { openFileCommand } from './openFile';
import { publishCommand } from './publish';
import { resumeCommand } from './recovery';
import { resolveCommand } from './resolve';
import { revertCommand } from './revert';
import { snapshotCommand } from './snapshot';
import { syncCommand } from './sync';
import type { CommandContext } from './types';
import {
  branchCompareCommand,
  compareClearCommand,
  compareOpenFileCommand,
  compareSwapCommand,
} from './compare';
import { diagnosticsBundleCommand } from './diagnostics';
import type { CompareFileElement } from '../providers/compareItems';

export type { CommandContext } from './types';

export function registerCommands(ctxProvider: () => CommandContext): vscode.Disposable[] {
  const disposables: vscode.Disposable[] = [];

  disposables.push(
    vscode.commands.registerCommand('flexvault.diffAgainstBase', async (...args: unknown[]) => {
      await diffAgainstBaseCommand(ctxProvider(), args[0], args[1]);
    }),

    vscode.commands.registerCommand('flexvault.clearCache', async () => {
      await clearCacheCommand(ctxProvider());
    }),
    vscode.commands.registerCommand('flexvault.publish', async (...args: unknown[]) => {
      const desc = typeof args[0] === 'string' ? args[0] : undefined;
      await publishCommand(ctxProvider(), desc);
    }),

    vscode.commands.registerCommand('flexvault.snapshot', async (...args: unknown[]) => {
      const desc = typeof args[0] === 'string' ? args[0] : undefined;
      await snapshotCommand(ctxProvider(), desc);
    }),

    vscode.commands.registerCommand('flexvault.sync', async (...args: unknown[]) => {
      const spec = typeof args[0] === 'string' ? args[0] : undefined;
      await syncCommand(ctxProvider(), spec);
    }),

    vscode.commands.registerCommand('flexvault.goto', async (...args: unknown[]) => {
      const spec = typeof args[0] === 'string' ? args[0] : undefined;
      await gotoCommand(ctxProvider(), spec);
    }),

    vscode.commands.registerCommand('flexvault.branchSwitch', async (...args: unknown[]) => {
      const branch = typeof args[0] === 'string' ? args[0] : undefined;
      await branchSwitchCommand(ctxProvider(), branch);
    }),

    vscode.commands.registerCommand('flexvault.branchNew', async (...args: unknown[]) => {
      const name = typeof args[0] === 'string' ? args[0] : undefined;
      await branchNewCommand(ctxProvider(), name);
    }),

    vscode.commands.registerCommand('flexvault.branchSwitchTo', async (...args: unknown[]) => {
      await branchSwitchToCommand(ctxProvider(), args[0]);
    }),

    vscode.commands.registerCommand('flexvault.branchCopyName', async (...args: unknown[]) => {
      await branchCopyNameCommand(ctxProvider(), args[0]);
    }),

    vscode.commands.registerCommand('flexvault.branchRetire', async (...args: unknown[]) => {
      await branchRetireCommand(ctxProvider(), args[0]);
    }),

    vscode.commands.registerCommand('flexvault.branchRestore', async (...args: unknown[]) => {
      await branchRestoreCommand(ctxProvider(), args[0]);
    }),

    vscode.commands.registerCommand('flexvault.branchRename', async (...args: unknown[]) => {
      await branchRenameCommand(ctxProvider(), args[0]);
    }),

    vscode.commands.registerCommand('flexvault.branchFilter', async () => {
      await branchFilterCommand(ctxProvider());
    }),

    vscode.commands.registerCommand('flexvault.branchRefresh', () => {
      ctxProvider().branchProvider?.refresh();
    }),

    vscode.commands.registerCommand('flexvault.branchCompare', async (...args: unknown[]) => {
      await branchCompareCommand(ctxProvider(), args[0]);
    }),

    vscode.commands.registerCommand('flexvault.compareOpenFile', async (...args: unknown[]) => {
      await compareOpenFileCommand(ctxProvider(), args[0] as CompareFileElement);
    }),

    vscode.commands.registerCommand('flexvault.compareSwap', () => {
      compareSwapCommand(ctxProvider());
    }),

    vscode.commands.registerCommand('flexvault.compareClear', () => {
      compareClearCommand(ctxProvider());
    }),

    vscode.commands.registerCommand('flexvault.compareRefresh', () => {
      ctxProvider().compareProvider?.refresh();
    }),

    vscode.commands.registerCommand('flexvault.diagnosticsBundle', async () => {
      await diagnosticsBundleCommand(ctxProvider());
    }),

    vscode.commands.registerCommand('flexvault.openFile', async (...args: unknown[]) => {
      await openFileCommand(ctxProvider(), ...args);
    }),

    vscode.commands.registerCommand('flexvault.revert', async (...args: unknown[]) => {
      await revertCommand(ctxProvider(), ...args);
    }),

    vscode.commands.registerCommand('flexvault.resolveMine', async (...args: unknown[]) => {
      await resolveCommand(ctxProvider(), 'mine', ...args);
    }),

    vscode.commands.registerCommand('flexvault.resolveTheirs', async (...args: unknown[]) => {
      await resolveCommand(ctxProvider(), 'theirs', ...args);
    }),

    vscode.commands.registerCommand('flexvault.resolveUndo', async (...args: unknown[]) => {
      await resolveCommand(ctxProvider(), 'undo', ...args);
    }),

    vscode.commands.registerCommand('flexvault.login', async () => {
      await loginCommand(ctxProvider());
    }),

    vscode.commands.registerCommand('flexvault.logout', async () => {
      await logoutCommand(ctxProvider());
    }),

    vscode.commands.registerCommand('flexvault.resume', async () => {
      await resumeCommand(ctxProvider(), 'continue');
    }),

    vscode.commands.registerCommand('flexvault.resumeRollback', async () => {
      await resumeCommand(ctxProvider(), 'rollback');
    }),

    vscode.commands.registerCommand('flexvault.openSettings', async () => {
      await vscode.commands.executeCommand('workbench.action.openSettings', 'flexvault');
    }),

    vscode.commands.registerCommand('flexvault.historyShowChanges', async (...args: unknown[]) => {
      await historyShowChangesCommand(
        ctxProvider(),
        args[0] as Parameters<typeof historyShowChangesCommand>[1],
      );
    }),

    vscode.commands.registerCommand('flexvault.historyGotoRevision', async (...args: unknown[]) => {
      await historyGotoRevisionCommand(
        ctxProvider(),
        args[0] as Parameters<typeof historyGotoRevisionCommand>[1],
      );
    }),

    vscode.commands.registerCommand('flexvault.historyCopyRevision', async (...args: unknown[]) => {
      await historyCopyRevisionCommand(
        ctxProvider(),
        args[0] as Parameters<typeof historyCopyRevisionCommand>[1],
      );
    }),

    vscode.commands.registerCommand('flexvault.historyOpenChange', async (...args: unknown[]) => {
      await historyOpenChangeCommand(
        ctxProvider(),
        args[0] as Parameters<typeof historyOpenChangeCommand>[1],
      );
    }),

    vscode.commands.registerCommand('flexvault.historyRefresh', () => {
      ctxProvider().historyProvider?.refresh();
    }),

    vscode.commands.registerCommand('flexvault.historyFilter', async (...args: unknown[]) => {
      await historyFilterCommand(ctxProvider(), args[0]);
    }),
  );

  return disposables;
}
