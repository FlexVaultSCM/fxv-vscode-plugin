/**
 * Notices revisions made outside the extension: a publish or snapshot from a
 * terminal, the desktop app or fxv-agent, or a fetch that brought in someone
 * else's publish. None of those touch working files, so the working-tree
 * watcher never fires for them, but every one rewrites a branch ledger under
 * `.fxv_workspace`. `fxv status` and `fxv history` write nothing there, so
 * refreshing on a ledger change cannot loop.
 *
 * Kept free of `vscode` so it can be tested; the caller supplies the watcher.
 */

/** Relative to the workspace root, forward slashes. */
export const LEDGER_GLOB = '.fxv_workspace/{draft_repo,published_repo}/ledgers/*.ledger';

export interface LedgerWatchOptions {
  /** Starts watching and calls back on every ledger event. Returns a stop function. */
  readonly subscribe: (onEvent: () => void) => () => void;
  /** Called once a burst of ledger events has settled. */
  readonly onLedgerChanged: () => void;
  /**
   * True while the extension's own write command runs. Those already refresh
   * everything when the queue drains, so their ledger writes are skipped.
   */
  readonly isBusy: () => boolean;
  readonly debounceMs?: number;
  /**
   * How long after the extension's own write to keep ignoring ledger events.
   * The watcher reports that write's ledger rewrite only after the queue has
   * drained, and the drain has already refreshed everything.
   */
  readonly quietAfterWriteMs?: number;
}

export class LedgerWatch {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly stop: () => void;
  private disposed = false;
  private quietUntil = 0;

  constructor(private readonly options: LedgerWatchOptions) {
    this.stop = options.subscribe(() => this.onEvent());
  }

  private onEvent(): void {
    if (this.disposed || this.options.isBusy() || Date.now() < this.quietUntil) {
      return;
    }
    if (this.timer) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => {
      this.timer = undefined;
      // A write may have started during the wait; its drain covers this.
      if (!this.disposed && !this.options.isBusy()) {
        this.options.onLedgerChanged();
      }
    }, this.options.debounceMs ?? 500);
  }

  /** Call when the extension's own writes finish and it has refreshed. */
  ownWriteFinished(): void {
    this.quietUntil = Date.now() + (this.options.quietAfterWriteMs ?? 1500);
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    this.stop();
  }
}
