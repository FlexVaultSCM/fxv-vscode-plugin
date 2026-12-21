import type {
  BranchInfo,
  BranchListOptions,
  BranchListPayload,
  BranchNewOptions,
  BranchNewPayload,
  BranchRenamePayload,
  BranchRetirePayload,
} from './branchTypes';
import type { CliRunner, RawResult, RunOptions, RunResult } from './runner';
import type { DiffPayload } from './diffTypes';
import type { EditsPayload } from './editsTypes';

export interface IntegrationRegisterOptions {
  /** Workspace path to associate the registration with. */
  readonly workspace: string;
  /** Optional integration ID override. Defaults to 'vscode' for a single global registry entry. */
  readonly id?: string;
  /** Version of the plugin. */
  readonly pluginVersion: string;
  /** Minimum compatible fxv version, inclusive. */
  readonly minVersion: string;
  /** Maximum compatible fxv version, exclusive. */
  readonly maxVersion: string;
}
import type {
  ChangeInfoPayload,
  DoctorPayload,
  HistoryPayload,
  LoginPayload,
  LogoutPayload,
  StatusPayload,
  WorkspaceSyncPayload,
} from './types.generated';

export type {
  BranchInfo,
  BranchListOptions,
  BranchListPayload,
  BranchNewOptions,
  BranchNewPayload,
  BranchRenamePayload,
  BranchRetirePayload,
};

/**
 * One typed function per subcommand, and the only surface the rest of the
 * extension is allowed to use. Callers pass values, never flags; the runner,
 * not the caller, decides between an envelope and raw bytes.
 */

export interface StatusOptions {
  /**
   * Skips the remote check, and with it the workspace lock. The only
   * contention-free way to read status.
   */
  readonly skipRemoteUpdate?: boolean;
  /** Skips the working-tree scan, so only snapshotted changes are reported. */
  readonly skipScan?: boolean;
}

export interface HistoryOptions {
  readonly count?: number;
  readonly branch?: string;
  readonly publishedOnly?: boolean;
  readonly draftOnly?: boolean;
}

export type RevertTarget =
  { readonly paths: readonly string[] } | { readonly all: true; readonly force?: boolean };

export type ResolveStrategy = 'mine' | 'theirs' | 'undo';

export type ResolveTarget = { readonly paths: readonly string[] } | { readonly all: true };

export interface ResumeOptions {
  /** Finish the interrupted operation, or undo what it applied. */
  readonly mode?: 'continue' | 'rollback';
  /** Re-check every file rather than only the unfinished ones. */
  readonly full?: boolean;
}

export interface FetchOptions {
  readonly repair?: boolean;
}

export interface FetchPayload {
  readonly bytes_downloaded: number;
  readonly repaired_files: readonly string[];
}

export class FxvCommands {
  constructor(private readonly runner: CliRunner) {}

  fetch(options: FetchOptions = {}, run: RunOptions = {}): Promise<RunResult<FetchPayload>> {
    const argv = ['fetch'];
    if (options.repair) {
      argv.push('--repair');
    }
    return this.runner.runJson<FetchPayload>(
      {
        argv,
        commandClass: 'locking-read',
        envelope: true,
      },
      run,
    );
  }

  status(options: StatusOptions = {}, run: RunOptions = {}): Promise<RunResult<StatusPayload>> {
    const argv = ['status'];
    if (options.skipRemoteUpdate) {
      argv.push('--skip-remote-update');
    }
    if (options.skipScan) {
      argv.push('--skip-scan');
    }
    // A plain status takes the workspace lock, so it queues behind mutations.
    // Only the --skip-remote-update form skips the remote check and the lock.
    return this.runner.runJson<StatusPayload>(
      {
        argv,
        commandClass: options.skipRemoteUpdate ? 'read' : 'locking-read',
        envelope: true,
      },
      run,
    );
  }

  /**
   * Success prints human text rather than a payload. An empty description is
   * never passed: `snapshot -d ""` hard-errors, and the SCM input box is empty
   * by default.
   */
  snapshot(description?: string, run: RunOptions = {}): Promise<RunResult<undefined>> {
    // The description rides on `-d`, which is a flag value rather than a
    // positional, so a description starting with a dash is already safe.
    return this.runner.runJson<undefined>(
      { argv: ['snapshot', ...describedBy(description)], commandClass: 'write', envelope: false },
      run,
    );
  }

  /**
   * Unlike `snapshot`, a description is required: `publish` without one is
   * rejected by the argument parser before the command runs.
   */
  publish(description: string, run: RunOptions = {}): Promise<RunResult<undefined>> {
    const described = describedBy(description);
    if (described.length === 0) {
      throw new Error('fxv publish needs a description.');
    }
    return this.runner.runJson<undefined>(
      { argv: ['publish', ...described], commandClass: 'write', envelope: false },
      run,
    );
  }

  sync(revisionSpec?: string, run: RunOptions = {}): Promise<RunResult<WorkspaceSyncPayload>> {
    return this.runner.runJson<WorkspaceSyncPayload>(
      {
        argv: ['sync'],
        ...(revisionSpec ? { positionals: [revisionSpec] } : {}),
        commandClass: 'write',
        envelope: true,
      },
      run,
    );
  }

  goto(revisionSpec: string, run: RunOptions = {}): Promise<RunResult<WorkspaceSyncPayload>> {
    return this.runner.runJson<WorkspaceSyncPayload>(
      { argv: ['goto'], positionals: [revisionSpec], commandClass: 'write', envelope: true },
      run,
    );
  }

  revert(target: RevertTarget, run: RunOptions = {}): Promise<RunResult<WorkspaceSyncPayload>> {
    const argv = ['revert'];
    let positionals: string[] = [];
    if ('all' in target) {
      argv.push('--all');
      if (target.force) {
        argv.push('--force');
      }
    } else {
      positionals = requirePaths(target.paths, 'revert');
    }
    return this.runner.runJson<WorkspaceSyncPayload>(
      { argv, positionals, commandClass: 'write', envelope: true },
      run,
    );
  }

  resolve(
    strategy: ResolveStrategy,
    target: ResolveTarget,
    run: RunOptions = {},
  ): Promise<RunResult<WorkspaceSyncPayload>> {
    const argv = ['resolve', `--${strategy}`];
    let positionals: string[] = [];
    if ('all' in target) {
      argv.push('--all');
    } else {
      positionals = requirePaths(target.paths, 'resolve');
    }
    return this.runner.runJson<WorkspaceSyncPayload>(
      { argv, positionals, commandClass: 'write', envelope: true },
      run,
    );
  }

  history(options: HistoryOptions = {}, run: RunOptions = {}): Promise<RunResult<HistoryPayload>> {
    const argv = ['history'];
    if (options.count !== undefined) {
      argv.push('-n', String(options.count));
    }
    if (options.branch) {
      argv.push('-b', options.branch);
    }
    if (options.publishedOnly) {
      argv.push('--published-only');
    } else if (options.draftOnly) {
      argv.push('--draft-only');
    }
    return this.runner.runJson<HistoryPayload>({ argv, commandClass: 'read', envelope: true }, run);
  }

  /** Defaults to changed files only, which is what the history view renders. */
  changeinfo(revisionSpec: string, run: RunOptions = {}): Promise<RunResult<ChangeInfoPayload>> {
    return this.runner.runJson<ChangeInfoPayload>(
      { argv: ['changeinfo'], positionals: [revisionSpec], commandClass: 'read', envelope: true },
      run,
    );
  }

  /** The only command that answers with bytes rather than an envelope. */
  cat(path: string, revisionSpec?: string, run: RunOptions = {}): Promise<RawResult> {
    const argv = revisionSpec ? ['cat', '-r', revisionSpec] : ['cat'];
    return this.runner.runRaw(
      { argv, positionals: [path], commandClass: 'read', envelope: false },
      run,
    );
  }

  resume(
    options: ResumeOptions = {},
    run: RunOptions = {},
  ): Promise<RunResult<WorkspaceSyncPayload>> {
    const argv = ['resume'];
    if (options.mode) {
      argv.push(`--${options.mode}`);
    }
    if (options.full) {
      argv.push('--full');
    }
    return this.runner.runJson<WorkspaceSyncPayload>(
      { argv, commandClass: 'write', envelope: true },
      run,
    );
  }

  /** `--fix` changes the workspace, so it queues as a mutation. */
  doctor(fix = false, run: RunOptions = {}): Promise<RunResult<DoctorPayload>> {
    const argv = fix ? ['doctor', '--fix'] : ['doctor'];
    return this.runner.runJson<DoctorPayload>(
      { argv, commandClass: fix ? 'write' : 'read', envelope: true },
      run,
    );
  }

  login(username: string, run: RunOptions = {}): Promise<RunResult<LoginPayload>> {
    return this.runner.runJson<LoginPayload>(
      { argv: ['login'], positionals: [username], commandClass: 'write', envelope: true },
      run,
    );
  }

  logout(run: RunOptions = {}): Promise<RunResult<LogoutPayload>> {
    return this.runner.runJson<LogoutPayload>(
      { argv: ['logout'], commandClass: 'write', envelope: true },
      run,
    );
  }

  /**
   * Other workspaces' unpublished edits under the workspace root, as
   * `fxv edits`. `skipRemoteUpdate` reads the listing the last fetch kept and
   * sends no request, which is what polling should use.
   */
  edits(
    options: { skipRemoteUpdate?: boolean } = {},
    run: RunOptions = {},
  ): Promise<RunResult<EditsPayload>> {
    const argv = ['edits'];
    if (options.skipRemoteUpdate) {
      argv.push('--skip-remote-update');
    }
    return this.runner.runJson<EditsPayload>({ argv, commandClass: 'read', envelope: true }, run);
  }

  /**
   * Writes a diagnostics zip (doctor report, recent logs, redacted config)
   * to `outputPath`, as `fxv doctor bundle --output <path>`.
   */
  doctorBundle(outputPath: string, run: RunOptions = {}): Promise<RunResult<unknown>> {
    return this.runner.runJson<unknown>(
      {
        argv: ['doctor', 'bundle', '--output', outputPath],
        commandClass: 'read',
        envelope: true,
        // The integrity check scales with the repo, so the read timeout would
        // kill it exactly when diagnostics are needed. The caller offers Cancel.
        timeoutSeconds: 0,
      },
      run,
    );
  }
  /** Files changed between two revisions, as `fxv diff '**' <left>,<right>`. */
  diffRevisions(
    left: string,
    right: string,
    run: RunOptions = {},
  ): Promise<RunResult<DiffPayload>> {
    return this.runner.runJson<DiffPayload>(
      {
        argv: ['diff'],
        positionals: ['**', `${left},${right}`],
        commandClass: 'read',
        envelope: true,
      },
      run,
    );
  }
  branchList(
    options: BranchListOptions = {},
    run: RunOptions = {},
  ): Promise<RunResult<BranchListPayload>> {
    const argv = ['branch', 'list'];
    if (options.all) {
      argv.push('--all');
    }
    if (options.mine) {
      argv.push('--mine');
    }
    if (options.global) {
      argv.push('--global');
    }
    if (options.includeRetired) {
      argv.push('--include-retired');
    }
    return this.runner.runJson<BranchListPayload>(
      { argv, commandClass: 'read', envelope: true },
      run,
    );
  }

  branchSwitch(branch: string, run: RunOptions = {}): Promise<RunResult<WorkspaceSyncPayload>> {
    return this.runner.runJson<WorkspaceSyncPayload>(
      { argv: ['branch', 'switch'], positionals: [branch], commandClass: 'write', envelope: true },
      run,
    );
  }

  branchNew(options: BranchNewOptions, run: RunOptions = {}): Promise<RunResult<BranchNewPayload>> {
    const argv = ['branch', 'new'];
    if (options.global) {
      argv.push('--global');
    }
    if (options.empty) {
      argv.push('--empty');
    }
    if (options.from) {
      argv.push('--from', options.from);
    }
    if (options.noSwitch) {
      argv.push('--no-switch');
    }
    return this.runner.runJson<BranchNewPayload>(
      { argv, positionals: [options.name], commandClass: 'write', envelope: true },
      run,
    );
  }

  /** `force` is required for a global branch, which retiring hides from everyone. */
  branchRetire(
    branch: string,
    force = false,
    run: RunOptions = {},
  ): Promise<RunResult<BranchRetirePayload>> {
    const argv = force ? ['branch', 'retire', '--force'] : ['branch', 'retire'];
    return this.runner.runJson<BranchRetirePayload>(
      { argv, positionals: [branch], commandClass: 'write', envelope: true },
      run,
    );
  }

  branchRestore(branch: string, run: RunOptions = {}): Promise<RunResult<BranchRetirePayload>> {
    return this.runner.runJson<BranchRetirePayload>(
      { argv: ['branch', 'restore'], positionals: [branch], commandClass: 'write', envelope: true },
      run,
    );
  }

  /** `force` is required for a global branch, which everyone refers to by name. */
  branchRename(
    branch: string,
    newName: string,
    force = false,
    run: RunOptions = {},
  ): Promise<RunResult<BranchRenamePayload>> {
    const argv = force ? ['branch', 'rename', '--force'] : ['branch', 'rename'];
    return this.runner.runJson<BranchRenamePayload>(
      { argv, positionals: [branch, newName], commandClass: 'write', envelope: true },
      run,
    );
  }

  /**
   * Registers this plugin instance with fxv's integration registry. Uses a fixed
   * integration ID ('vscode') by default so VS Code maintains a single machine-level
   * entry rather than fragmenting per workspace. Best-effort: callers should
   * fire-and-forget and log failures rather than surfacing them to the user.
   */
  integrationRegister(
    options: IntegrationRegisterOptions,
    run: RunOptions = {},
  ): Promise<RunResult<undefined>> {
    const id = options.id ?? 'vscode';
    return this.runner.runJson<undefined>(
      {
        argv: [
          'integration',
          'register',
          '--id',
          id,
          '--name',
          'vscode',
          '--plugin-version',
          options.pluginVersion,
          '--min',
          options.minVersion,
          '--max-version',
          options.maxVersion,
          '--workspace',
          options.workspace,
        ],
        commandClass: 'read',
        envelope: false,
      },
      run,
    );
  }
}

function describedBy(description: string | undefined): string[] {
  const trimmed = description?.trim() ?? '';
  return trimmed.length > 0 ? ['-d', trimmed] : [];
}

function requirePaths(paths: readonly string[], command: string): string[] {
  if (paths.length === 0) {
    throw new Error(`fxv ${command} needs at least one path, or --all.`);
  }
  return [...paths];
}
