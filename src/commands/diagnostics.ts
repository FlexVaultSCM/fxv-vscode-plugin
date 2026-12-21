import * as fs from 'fs';
import * as path from 'path';

import * as vscode from 'vscode';

import { handleCommandFailure } from './errorHandler';
import type { CommandContext } from './types';

/** `fxv-diagnostics-20261221-163000.zip`, local time. */
export function defaultBundleName(now: Date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `fxv-diagnostics-${date}-${time}.zip`;
}

/**
 * Saves a diagnostics bundle from `fxv doctor bundle` for attaching to a bug
 * report. The CLI can exit non-zero when a check fails and still write the
 * zip, so success is judged by the file existing afterwards.
 */
export async function diagnosticsBundleCommand(ctx: CommandContext): Promise<void> {
  if (!ctx.rootUri) {
    void vscode.window.showErrorMessage('No FlexVault workspace is currently open.');
    return;
  }
  const target = await vscode.window.showSaveDialog({
    defaultUri: vscode.Uri.joinPath(ctx.rootUri, '..', defaultBundleName()),
    filters: { 'Zip archive': ['zip'] },
    saveLabel: 'Save Diagnostics',
    title: 'Save FlexVault Diagnostics Bundle',
  });
  if (!target) {
    return;
  }
  const outputPath = target.fsPath;
  // Write beside the target and move it into place afterwards, so an existing
  // file is only replaced by a bundle that was actually written.
  const partialPath = `${outputPath}.${process.pid}.partial.zip`;
  await fs.promises.rm(partialPath, { force: true });

  const result = await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: 'Collecting FlexVault diagnostics...',
      cancellable: true,
    },
    (_progress, token) => ctx.fxv.doctorBundle(partialPath, { cancellation: token }),
  );

  if (!fs.existsSync(partialPath)) {
    if (!result.ok) {
      if (result.failure !== 'cancelled') {
        handleCommandFailure('Diagnostics Bundle', result, ctx);
      }
    } else {
      void vscode.window.showErrorMessage('fxv reported success but wrote no diagnostics bundle.');
    }
    return;
  }
  if (!result.ok && result.failure === 'cancelled') {
    await fs.promises.rm(partialPath, { force: true });
    return;
  }
  try {
    await fs.promises.rename(partialPath, outputPath);
  } catch (error) {
    await fs.promises.rm(partialPath, { force: true });
    void vscode.window.showErrorMessage(
      `Could not save diagnostics to ${outputPath}: ${error instanceof Error ? error.message : String(error)}`,
    );
    return;
  }

  const message = result.ok
    ? `Saved diagnostics to ${path.basename(outputPath)}.`
    : `Saved diagnostics to ${path.basename(outputPath)}. Some checks failed; the bundle includes the details.`;
  const reveal = 'Reveal in File Explorer';
  const choice = await vscode.window.showInformationMessage(message, reveal);
  if (choice === reveal) {
    await vscode.commands.executeCommand('revealFileInOS', target);
  }
}
