import * as path from 'path';
import * as vscode from 'vscode';

import { FxvCommands } from './cli/commands';
import { CliDiscovery } from './cli/discovery';
import { EXIT_CODES } from './cli/envelope';
import { describeLockHolder, parseLockHolder } from './cli/lockErrors';
import { CliRunner } from './cli/runner';
import { SUPPORTED_CLI_RANGE, VersionGuard } from './cli/versionGuard';
import { WorkspaceRoots } from './cli/workspace';
import { registerCommands } from './commands';
import { notifyClientUpgradeRequired } from './commands/errorHandler';
import { historyFilterDescription } from './commands/history';
import { LINKS, type LinkName } from './links';
import { ContentCache } from './providers/contentCache';
import { FxvContentProvider, FXV_SCHEME } from './providers/contentProvider';
import type { HistoryTreeElement } from './providers/historyItems';
import { HistoryTreeProvider, type HistoryFilter } from './providers/historyTree';
import type { BranchElement } from './providers/branchItems';
import { BranchTreeProvider } from './providers/branchTree';
import type { CompareFileElement } from './providers/compareItems';
import { CompareTreeProvider } from './providers/compareTree';
import { FlexVaultDecorationProvider } from './scm/decorations';
import { OtherEditsDecorationProvider } from './scm/otherEdits';
import { FlexVaultScmProvider } from './scm/provider';
import { ContextKeys } from './state/contextKeys';
import { FetchCoordinator } from './state/fetchCoordinator';
import { RecoveryManager } from './state/recovery';
import { LEDGER_GLOB, LedgerWatch } from './state/ledgerWatch';
import type { StatusPayload } from './cli/types.generated';
import { StatusCache } from './state/statusCache';
import { Log } from './ui/log';
import { StatusBar } from './ui/statusBar';

const EXTENSION_ID = 'flexvault.flexvault-vscode';

let log: Log | undefined;

export function activate(context: vscode.ExtensionContext): void {
  log = new Log();
  context.subscriptions.push(log);

  const version = vscode.extensions.getExtension(EXTENSION_ID)?.packageJSON?.version ?? 'unknown';
  log.info(`FlexVault ${version} activated on VS Code ${vscode.version}.`);

  const discovery = new CliDiscovery(log);
  reportCliLocation(discovery);

  const roots = new WorkspaceRoots(log);
  const versionGuard = new VersionGuard();
  const contextKeys = new ContextKeys((key, value) =>
    vscode.commands.executeCommand('setContext', key, value),
  );
  void contextKeys.setCliNotFound(discovery.locate().source === 'fallback');

  const statusBar = new StatusBar();
  context.subscriptions.push(statusBar);

  const recoveryManager = new RecoveryManager({
    showLog: () => log?.show(),
    executeCommand: (command) => void vscode.commands.executeCommand(command),
  });

  const cacheDir = path.join(context.globalStorageUri.fsPath, 'cat-cache');
  const contentCache = new ContentCache({
    cacheDir,
    maxDiskSizeMB: numberSetting('contentCacheSizeMB', 512),
    log,
  });
  void contentCache.initialize();

  let scmProvider: FlexVaultScmProvider | undefined;
  let statusCache: StatusCache | undefined;
  let fetchCoordinator: FetchCoordinator | undefined;
  let decorationProvider: FlexVaultDecorationProvider | undefined;
  let rootSubscriptions: vscode.Disposable[] = [];
  // Tracks whether the status-error popup has already been shown for the
  // current error streak, so repeated debounced retries (e.g. from file-save
  // events while the repo stays unreadable) don't stack duplicate popups.
  let statusErrorNotified = false;

  // Mirrors the runner's mutation queue, for watchers that defer to it.
  let cliBusy = false;
  // Set per root: refreshes status first, then the views that read it.
  let onWritesDrained: (() => void) | undefined;
  // False once a status read fails, so History and Branches stop trusting the
  // last good payload and run their own status until one succeeds again.
  let statusFresh = false;
  const runner = new CliRunner({
    binary: () => discovery.locate().path,
    cwd: () => roots.primary()?.path,
    readTimeoutSeconds: () => numberSetting('readTimeoutSeconds', 60),
    writeTimeoutSeconds: () => numberSetting('writeTimeoutSeconds', 0),
    versionGuard,
    log,
    onBusyChanged: (busy) => {
      cliBusy = busy;
      void contextKeys.setBusy(busy);
      scmProvider?.setBusy(busy);
      // History only moves on a write command, so refresh once the mutation
      // queue drains rather than on every debounced status read.
      if (!busy) {
        compareProvider.refresh();
        if (onWritesDrained) {
          onWritesDrained();
        } else {
          historyProvider.refresh();
          branchProvider.refresh();
        }
      }
    },
    onPossiblyInterrupted: (reason) => {
      log?.error(`The workspace may be mid-operation: ${reason}. Run fxv status to check.`);
      void contextKeys.setInterrupted(true);
    },
    onVersionVerdict: (blocked) => {
      void contextKeys.setCliIncompatible(blocked);
    },
  });
  const fxv = new FxvCommands(runner);

  const initialFilter = stringSetting('historyFilter', 'all');
  const normalizedFilter: HistoryFilter =
    initialFilter === 'draft' || initialFilter === 'published' ? initialFilter : 'all';
  const historyProvider = new HistoryTreeProvider(
    fxv,
    () => numberSetting('historyLimit', 50, 1),
    log,
    normalizedFilter,
    () => (statusFresh ? statusCache?.status : undefined),
  );
  const historyTreeView = vscode.window.createTreeView<HistoryTreeElement>('flexvaultHistory', {
    treeDataProvider: historyProvider,
  });
  historyTreeView.description = historyFilterDescription(normalizedFilter);
  context.subscriptions.push(historyProvider, historyTreeView);

  const branchProvider = new BranchTreeProvider(fxv, log, undefined, () =>
    statusFresh ? statusCache?.status : undefined,
  );
  const branchTreeView = vscode.window.createTreeView<BranchElement>('flexvaultBranches', {
    treeDataProvider: branchProvider,
  });
  context.subscriptions.push(branchProvider, branchTreeView);

  const compareProvider = new CompareTreeProvider(
    fxv,
    (comparing) => void contextKeys.setComparing(comparing),
    log,
  );
  const compareTreeView = vscode.window.createTreeView<CompareFileElement>('flexvaultCompare', {
    treeDataProvider: compareProvider,
  });
  compareProvider.attachView(compareTreeView);
  context.subscriptions.push(compareProvider, compareTreeView);

  const teardownRoot = () => {
    for (const d of rootSubscriptions) {
      d.dispose();
    }
    rootSubscriptions = [];
    scmProvider = undefined;
    statusCache = undefined;
    statusFresh = false;
    onWritesDrained = undefined;
    fetchCoordinator?.dispose();
    fetchCoordinator = undefined;
    decorationProvider?.setIgnoreChecker(undefined);
    decorationProvider = undefined;
    statusBar.clearError();
    recoveryManager.clear();
    void contextKeys.setStatusError(false);
    statusErrorNotified = false;
  };

  const setupRoot = () => {
    teardownRoot();
    const primary = roots.primary();
    reportWorkspaceRoot(roots);
    // History is keyed to the active root's fxv workspace, same as scmProvider
    // and statusCache below; without this it keeps showing the previous
    // root's commits until some unrelated event happens to trigger a refresh.
    historyProvider.refresh();
    branchProvider.refresh();
    // A comparison belongs to the previous root's repo.
    compareProvider.setComparison(undefined);

    if (!primary) {
      void contextKeys.setEnabled(false);
      return;
    }

    void contextKeys.setEnabled(true);
    void contextKeys.setCliIncompatible(versionGuard.blocked);
    const rootUri = vscode.Uri.file(primary.path);

    decorationProvider = new FlexVaultDecorationProvider();
    rootSubscriptions.push(vscode.window.registerFileDecorationProvider(decorationProvider));

    const otherEdits = new OtherEditsDecorationProvider(
      fxv,
      primary.path,
      () => booleanSetting('showOtherWorkspaceEdits', true),
      log,
    );
    rootSubscriptions.push(otherEdits, vscode.window.registerFileDecorationProvider(otherEdits));
    // Other workspaces' edits only change on a fetch or a publish, not on a
    // local save, so this refreshes there rather than on every status read.
    void otherEdits.refresh();
    let lastHead: string | undefined;
    // Set while refreshStatusThenViews's status read runs; that read refreshes the views
    // itself, so a head change it reports must not refresh them twice.
    let drainPending = false;
    // Reads status first, so History and Branches load once and show the new
    // head, instead of once from the old status and again from the new one.
    const refreshStatusThenViews = (): void => {
      drainPending = true;
      // A write's own follow-up status read coalesces with this one.
      void statusCache?.refresh({ skipRemoteUpdate: true }).then((status) => {
        drainPending = false;
        if (!status) {
          statusFresh = false;
        }
        historyProvider.refresh();
        branchProvider.refresh();
      });
    };

    const ledgerWatch = new LedgerWatch({
      subscribe: (onEvent) => {
        const watcher = vscode.workspace.createFileSystemWatcher(
          new vscode.RelativePattern(rootUri, LEDGER_GLOB),
        );
        const subs = [
          watcher.onDidCreate(onEvent),
          watcher.onDidChange(onEvent),
          watcher.onDidDelete(onEvent),
        ];
        return () => {
          subs.forEach((d) => d.dispose());
          watcher.dispose();
        };
      },
      isBusy: () => cliBusy,
      onLedgerChanged: () => {
        log?.debug('A branch ledger changed outside the extension; refreshing.');
        void otherEdits.refresh();
        compareProvider.refresh();
        refreshStatusThenViews();
      },
    });
    rootSubscriptions.push(ledgerWatch);
    onWritesDrained = () => {
      ledgerWatch.ownWriteFinished();
      refreshStatusThenViews();
    };
    rootSubscriptions.push(
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('flexvault.showOtherWorkspaceEdits')) {
          void otherEdits.refresh();
        }
      }),
    );

    statusCache = new StatusCache(fxv, rootUri, {
      getDebounceMs: () => numberSetting('refreshDebounceMs', 300),
      isWatchEnabled: () => booleanSetting('watchEnabled', true),
      getWatchExclude: () => stringArraySetting('watchExclude', []),
      log,
      onInterrupted: (error) => {
        statusFresh = false;
        void contextKeys.setInterrupted(true);
        recoveryManager.handleInterrupted(error);
      },
      onLockContention: (msg) => {
        statusFresh = false;
        const holder = parseLockHolder(msg);
        const description = describeLockHolder(holder);
        void vscode.window
          .showWarningMessage(`Workspace is locked by ${description}.`, 'Retry', 'Show Log')
          .then((action) => {
            if (action === 'Retry') {
              void statusCache?.refresh({ skipRemoteUpdate: false });
            } else if (action === 'Show Log') {
              log?.show();
            }
          });
      },
      onStatusError: (msg, exitCode) => {
        statusFresh = false;
        void contextKeys.setStatusError(true);
        statusBar.showError(msg);
        scmProvider?.setError(true);
        if (exitCode === EXIT_CODES.clientUpgradeRequired) {
          notifyClientUpgradeRequired(msg, log);
        } else if (!statusErrorNotified) {
          statusErrorNotified = true;
          void vscode.window.showErrorMessage(`FlexVault: ${msg}`, 'Show Log').then((action) => {
            if (action === 'Show Log') {
              log?.show();
            }
          });
        }
      },
    });
    rootSubscriptions.push(statusCache);

    decorationProvider.setIgnoreChecker((rel) => statusCache?.isPathIgnored(rel) ?? false);
    rootSubscriptions.push(statusCache.onDidChangeIgnoreRules(() => decorationProvider?.refresh()));

    rootSubscriptions.push(
      statusCache.onDidChangeStatus((status) => {
        decorationProvider?.update(status, rootUri);
        // History and Branches read this status rather than running their
        // own, so they refresh when it reports a new branch or head.
        const wasStale = !statusFresh;
        statusFresh = status !== undefined;
        const head = status ? headKey(status) : undefined;
        if ((head !== lastHead || wasStale) && !drainPending) {
          historyProvider.refresh();
          branchProvider.refresh();
        }
        lastHead = head;
        void contextKeys.updateFromStatus(status);
        if (status) {
          scmProvider?.setError(false);
          statusBar.clearError();
          statusErrorNotified = false;
        }
        recoveryManager.clear();
      }),
    );

    scmProvider = new FlexVaultScmProvider(rootUri, statusCache, log, version);
    rootSubscriptions.push(scmProvider);

    // Document and file hooks triggering debounced lock-free status refresh
    rootSubscriptions.push(
      vscode.workspace.onDidSaveTextDocument((doc) => {
        if (doc.uri.scheme === 'file') {
          const rel = path.relative(primary.path, doc.uri.fsPath);
          if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
            statusCache?.scheduleRefresh({ debounce: true, skipRemoteUpdate: true });
          }
        }
      }),
      vscode.workspace.onDidCreateFiles(() => {
        statusCache?.scheduleRefresh({ debounce: true, skipRemoteUpdate: true });
      }),
      vscode.workspace.onDidDeleteFiles(() => {
        statusCache?.scheduleRefresh({ debounce: true, skipRemoteUpdate: true });
      }),
      vscode.workspace.onDidRenameFiles(() => {
        statusCache?.scheduleRefresh({ debounce: true, skipRemoteUpdate: true });
      }),
    );

    // Initial status check
    void statusCache.refresh({ skipRemoteUpdate: true }).then((status) => {
      if (status) {
        const { current_branch: branch, file_change_counts: counts, head_commit: head } = status;
        log?.info(
          `On branch ${branch} (${head.state}), ${counts.total} changed ${counts.total === 1 ? 'file' : 'files'}.`,
        );
      }
    });

    // Register this plugin instance with fxv's integration registry. Best-effort:
    // failures are logged and silently dropped so activation is never blocked.
    const { floor, ceiling } = SUPPORTED_CLI_RANGE;
    const minVersion = `${floor.major}.${floor.minor}.${floor.patch}`;
    const maxVersion = `${ceiling.major}.${ceiling.minor}.${ceiling.patch}`;
    void fxv
      .integrationRegister({
        workspace: primary.path,
        pluginVersion: version,
        minVersion,
        maxVersion,
      })
      .then(() => {
        log?.info(`Registered vscode integration for workspace ${primary.path}.`);
      })
      .catch((err: unknown) => {
        log?.error(
          `Integration registration failed (non-fatal): ${err instanceof Error ? err.message : String(err)}`,
        );
      });

    // Background periodic fetch of remote metadata
    fetchCoordinator = new FetchCoordinator(() => fxv.fetch(), {
      getPeriodSeconds: () => numberSetting('fetchPeriodSeconds', 120),
      isBlocked: () => versionGuard.blocked,
      onFetchSuccess: (payload) => {
        log?.info(`Background fetch completed: ${payload.bytes_downloaded} bytes downloaded.`);
        // Edit state moves with every fetch, even one that brings no revisions.
        void otherEdits.refresh();
        if (payload.bytes_downloaded > 0) {
          compareProvider.refresh();
          refreshStatusThenViews();
        }
      },
      onFetchError: (err) => {
        log?.debug(
          `Background fetch skipped or failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      },
    });
    rootSubscriptions.push({ dispose: () => fetchCoordinator?.dispose() });
    fetchCoordinator.start();
  };

  setupRoot();

  context.subscriptions.push(
    { dispose: teardownRoot },
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      roots.invalidate();
      setupRoot();
    }),
  );

  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('flexvault.logLevel')) {
        log?.refreshLevel();
      }
      if (event.affectsConfiguration('flexvault.cliPath')) {
        discovery.invalidate();
        versionGuard.reset();
        void contextKeys.setCliIncompatible(versionGuard.blocked);
        void contextKeys.setCliNotFound(discovery.locate().source === 'fallback');
      }
      if (event.affectsConfiguration('flexvault.contentCacheSizeMB')) {
        contentCache.updateCap(numberSetting('contentCacheSizeMB', 512));
      }
      if (
        event.affectsConfiguration('flexvault.watchEnabled') ||
        event.affectsConfiguration('flexvault.watchExclude') ||
        event.affectsConfiguration('files.watcherExclude')
      ) {
        statusCache?.updateConfiguration();
      }
      if (event.affectsConfiguration('flexvault.historyLimit')) {
        historyProvider.refresh();
      }
      if (event.affectsConfiguration('flexvault.historyFilter')) {
        const raw = stringSetting('historyFilter', 'all');
        const filter: HistoryFilter = raw === 'draft' || raw === 'published' ? raw : 'all';
        historyProvider.setFilter(filter);
        historyTreeView.description = historyFilterDescription(filter);
      }
      if (event.affectsConfiguration('flexvault.fetchPeriodSeconds')) {
        fetchCoordinator?.restart();
      }
    }),
  );

  const contentProvider = new FxvContentProvider(fxv, contentCache, log);
  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(FXV_SCHEME, contentProvider),
    contentProvider,
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('flexvault.showLog', () => {
      log?.show();
    }),
    vscode.commands.registerCommand('flexvault.refresh', async () => {
      recoveryManager.resetBanner();
      if (statusCache) {
        await statusCache.refresh({ skipRemoteUpdate: false });
      }
    }),
    vscode.commands.registerCommand('flexvault.openDocumentation', () => openLink('docs')),
    vscode.commands.registerCommand('flexvault.openWebsite', () => openLink('website')),
    vscode.commands.registerCommand('flexvault.reportFeedback', () => openLink('discord')),
    ...registerCommands(() => ({
      fxv,
      statusCache,
      scmProvider,
      contentCache,
      historyTreeView,
      historyProvider,
      branchTreeView,
      branchProvider,
      compareProvider,
      log,
      context,
      rootUri: roots.primary() ? vscode.Uri.file(roots.primary()!.path) : undefined,
    })),
  );
}

function reportCliLocation(discovery: CliDiscovery): void {
  const location = discovery.locate();
  if (location.source === 'fallback') {
    log?.error(
      `No fxv binary was found in the standard locations or on PATH, so \`${location.path}\` will be spawned as a bare command. Set flexvault.cliPath if fxv is installed elsewhere.`,
    );
    return;
  }
  log?.info(`Using the fxv binary at ${location.path}.`);
}

function reportWorkspaceRoot(roots: WorkspaceRoots): void {
  const root = roots.primary();
  if (!root) {
    log?.info('No FlexVault workspace was found in the open folders.');
    return;
  }
  log?.info(`Using the FlexVault workspace at ${root.path}.`);
}

function numberSetting(name: string, fallback: number, min = 0): number {
  const value = vscode.workspace.getConfiguration('flexvault').get<number>(name);
  return typeof value === 'number' && Number.isFinite(value) && value >= min ? value : fallback;
}

function booleanSetting(name: string, fallback: boolean): boolean {
  const value = vscode.workspace.getConfiguration('flexvault').get<boolean>(name);
  return typeof value === 'boolean' ? value : fallback;
}

function stringArraySetting(name: string, fallback: string[]): string[] {
  const value = vscode.workspace.getConfiguration('flexvault').get<string[]>(name);
  return Array.isArray(value) ? value : fallback;
}

function stringSetting(name: string, fallback: string): string {
  const value = vscode.workspace.getConfiguration('flexvault').get<string>(name);
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

function openLink(name: LinkName): Thenable<boolean> {
  const url = LINKS[name];
  log?.debug(`Opening ${url}.`);
  return vscode.env.openExternal(vscode.Uri.parse(url));
}

export function deactivate(): void {
  log?.info('FlexVault deactivated.');
  log = undefined;
}

/** Changes when the workspace moves to another branch or revision. */
function headKey(status: StatusPayload): string {
  return `${status.current_branch}\u0000${JSON.stringify(status.head_commit)}`;
}
