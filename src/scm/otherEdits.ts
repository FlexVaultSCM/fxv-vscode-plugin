import * as path from 'path';

import * as vscode from 'vscode';

import type { FxvCommands } from '../cli/commands';
import type { Logger } from '../cli/logger';
import { otherEditsFromPayload } from './otherEditsItems';

export const OTHER_EDITS_THEME_COLOR_ID = 'flexvault.otherEditsResourceForeground';

const isCaseInsensitive = process.platform === 'win32' || process.platform === 'darwin';

/**
 * Marks files that other workspaces changed in unpublished drafts, read from
 * `fxv edits --skip-remote-update` (the listing kept by the last fetch or
 * status, so a refresh sends no request). VS Code merges this with the
 * workspace's own status decoration, which wins the badge when both apply.
 */
export class OtherEditsDecorationProvider
  implements vscode.FileDecorationProvider, vscode.Disposable
{
  private readonly _onDidChangeFileDecorations = new vscode.EventEmitter<
    vscode.Uri | vscode.Uri[] | undefined
  >();
  readonly onDidChangeFileDecorations = this._onDidChangeFileDecorations.event;

  private decorationsByPath = new Map<string, vscode.FileDecoration>();
  private inFlight: Promise<void> | undefined;
  private queued = false;

  constructor(
    private readonly fxv: FxvCommands,
    private readonly rootPath: string,
    private readonly isEnabled: () => boolean,
    private readonly log?: Logger,
  ) {}

  /** Re-reads the edit listing. Calls made while one runs collapse into a single follow-up. */
  refresh(): Promise<void> {
    if (this.inFlight) {
      this.queued = true;
      return this.inFlight;
    }
    this.inFlight = this.load().finally(() => {
      this.inFlight = undefined;
      if (this.queued) {
        this.queued = false;
        void this.refresh();
      }
    });
    return this.inFlight;
  }

  private async load(): Promise<void> {
    if (!this.isEnabled()) {
      this.replace(new Map());
      return;
    }
    const result = await this.fxv.edits({ skipRemoteUpdate: true });
    if (!result.ok) {
      // Older CLIs lack `edits`; keep the last good listing rather than flicker.
      this.log?.debug(`Could not read other workspaces' edits: ${result.message}`);
      return;
    }
    const next = new Map<string, vscode.FileDecoration>();
    for (const data of otherEditsFromPayload(result.payload)) {
      const dec = new vscode.FileDecoration(
        'E',
        data.tooltip,
        new vscode.ThemeColor(OTHER_EDITS_THEME_COLOR_ID),
      );
      dec.propagate = data.propagate;
      next.set(isCaseInsensitive ? data.path.toLowerCase() : data.path, dec);
    }
    this.replace(next);
  }

  private replace(next: Map<string, vscode.FileDecoration>): void {
    if (next.size === 0 && this.decorationsByPath.size === 0) {
      return;
    }
    this.decorationsByPath = next;
    this._onDidChangeFileDecorations.fire(undefined);
  }

  provideFileDecoration(uri: vscode.Uri): vscode.FileDecoration | undefined {
    if (uri.scheme !== 'file') {
      return undefined;
    }
    const rel = path.relative(this.rootPath, uri.fsPath).replace(/\\/g, '/');
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      return undefined;
    }
    return this.decorationsByPath.get(isCaseInsensitive ? rel.toLowerCase() : rel);
  }

  dispose(): void {
    this._onDidChangeFileDecorations.dispose();
  }
}
