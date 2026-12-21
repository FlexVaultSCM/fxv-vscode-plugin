import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { FxvCommands } from '../../cli/commands';
import type { CommitElement } from '../../providers/historyItems';
import { HistoryTreeProvider } from '../../providers/historyTree';

/**
 * A parented_draft head whose local_snapshot is a draft on top of `revision`
 * (main.<revision>.<draftRevision>). Omitting draftRevision defaults to 0,
 * which is what the workspace actually reports when the head sits exactly at
 * the published revision with no draft changes: the CLI's own alias for its
 * published parent (main.<revision>.0), not a `type: 'published'` commit.
 */
function parentedHead(revision: number, draftRevision = 0) {
  return {
    head_commit: {
      state: 'parented_draft' as const,
      local_snapshot: {
        commit: { branch: 'main', type: 'draft' as const, revision, draft_revision: draftRevision },
        timestamp_millis_since_epoch_utc: Date.now(),
        author_id: 'u1',
        author_display_name: 'Ada',
        author_details: { type: 'Local' as const },
      },
      published_head: {
        commit: { branch: 'main', type: 'published' as const, revision },
        timestamp_millis_since_epoch_utc: Date.now(),
        author_id: 'u1',
        author_display_name: 'Ada',
        author_details: { type: 'Local' as const },
      },
    },
  };
}

describe('HistoryTreeProvider', () => {
  let fxv: {
    history: ReturnType<typeof vi.fn>;
    changeinfo: ReturnType<typeof vi.fn>;
    status: ReturnType<typeof vi.fn>;
  };
  let provider: HistoryTreeProvider;

  beforeEach(() => {
    fxv = {
      history: vi.fn(),
      changeinfo: vi.fn(),
      status: vi.fn().mockResolvedValue({
        ok: true,
        payload: { head_commit: { state: 'empty_branch', branch: 'main' } },
      }),
    };
    provider = new HistoryTreeProvider(fxv as unknown as FxvCommands, () => 50);
  });

  it('loads root commits from history, honoring the configured limit', async () => {
    fxv.history.mockResolvedValue({
      ok: true,
      payload: {
        entries: [
          {
            commit: { branch: 'main', type: 'published', revision: 11 },
            timestamp_millis_since_epoch_utc: Date.now(),
            author_id: 'u1',
            author_display_name: 'Ada',
            author_details: { type: 'Local' },
            description: 'Fix the thing',
          },
        ],
      },
    });

    const children = await provider.getChildren();

    expect(fxv.history).toHaveBeenCalledWith({ count: 50 });
    expect(fxv.status).toHaveBeenCalledWith({ skipRemoteUpdate: true, skipScan: true });
    expect(children).toHaveLength(1);
    expect((children[0] as CommitElement).spec).toBe('main.11');
  });

  it("reuses the extension's status instead of running fxv status", async () => {
    fxv.history.mockResolvedValue({ ok: true, payload: { entries: [] } });
    const cached = { head_commit: { state: 'empty_branch', branch: 'main' } };
    provider = new HistoryTreeProvider(
      fxv as unknown as FxvCommands,
      () => 50,
      undefined,
      'all',
      () => cached as never,
    );

    await provider.getChildren();

    expect(fxv.status).not.toHaveBeenCalled();
  });

  it('marks the published revision as Synced when the head sits exactly there, with no draft', async () => {
    fxv.status.mockResolvedValue({ ok: true, payload: parentedHead(11) });
    fxv.history.mockResolvedValue({
      ok: true,
      payload: {
        entries: [
          {
            commit: { branch: 'main', type: 'published', revision: 11 },
            timestamp_millis_since_epoch_utc: Date.now(),
            author_id: 'u1',
            author_display_name: 'Ada',
            author_details: { type: 'Local' },
          },
          {
            commit: { branch: 'main', type: 'published', revision: 9 },
            timestamp_millis_since_epoch_utc: Date.now(),
            author_id: 'u1',
            author_display_name: 'Ada',
            author_details: { type: 'Local' },
          },
        ],
      },
    });

    const [synced, notSynced] = (await provider.getChildren()) as CommitElement[];
    const syncedItem = provider.getTreeItem(synced!);
    const notSyncedItem = provider.getTreeItem(notSynced!);

    expect(syncedItem.description).toContain('Synced');
    expect((syncedItem.iconPath as { id: string }).id).toBe('check');
    expect((syncedItem.iconPath as { color?: { id: string } }).color?.id).toBe(
      'gitDecoration.addedResourceForeground',
    );
    expect(notSyncedItem.description).not.toContain('Synced');
    expect((notSyncedItem.iconPath as { id: string }).id).toBe('git-commit');
    expect((notSyncedItem.iconPath as { color?: unknown }).color).toBeUndefined();
  });

  it('collapses a clean sync (draft_revision 0, the CLI alias for its published parent) to the published spec', async () => {
    // Regression: local_snapshot reports type 'draft', draft_revision 0 even
    // with zero local changes, since get_workspace_head_commit_state always
    // treats the current branch as a draft branch. Comparing that spec
    // (main.11.0) against the published history entry's spec (main.11) by
    // exact string equality left a clean published sync permanently unmarked.
    fxv.status.mockResolvedValue({ ok: true, payload: parentedHead(11) });
    fxv.history.mockResolvedValue({
      ok: true,
      payload: {
        entries: [
          {
            commit: { branch: 'main', type: 'published', revision: 11 },
            timestamp_millis_since_epoch_utc: Date.now(),
            author_id: 'u1',
            author_display_name: 'Ada',
            author_details: { type: 'Local' },
          },
        ],
      },
    });

    const [commit] = (await provider.getChildren()) as CommitElement[];
    const item = provider.getTreeItem(commit!);

    expect(item.description).toContain('Synced');
    expect((item.iconPath as { id: string }).id).toBe('check');
    expect((item.iconPath as { color?: { id: string } }).color?.id).toBe(
      'gitDecoration.addedResourceForeground',
    );
  });

  it('marks the exact draft the workspace is on as Synced too, not only its published parent', async () => {
    fxv.status.mockResolvedValue({ ok: true, payload: parentedHead(11, 3) });
    fxv.history.mockResolvedValue({
      ok: true,
      payload: {
        entries: [
          {
            commit: { branch: 'main', type: 'draft', revision: 11, draft_revision: 3 },
            timestamp_millis_since_epoch_utc: Date.now(),
            author_id: 'u1',
            author_display_name: 'Ada',
            author_details: { type: 'Local' },
          },
          {
            commit: { branch: 'main', type: 'published', revision: 11 },
            timestamp_millis_since_epoch_utc: Date.now(),
            author_id: 'u1',
            author_display_name: 'Ada',
            author_details: { type: 'Local' },
          },
        ],
      },
    });

    const [currentDraft, publishedParent] = (await provider.getChildren()) as CommitElement[];
    const draftItem = provider.getTreeItem(currentDraft!);
    const parentItem = provider.getTreeItem(publishedParent!);

    // Still reads as a draft (muted color), but the check icon and "Synced"
    // wording mark it as exactly where the workspace is, per the user's
    // report that only the published parent was ever getting the badge.
    expect(draftItem.description).toContain('Synced');
    expect((draftItem.iconPath as { id: string }).id).toBe('check');
    expect((draftItem.iconPath as { color?: { id: string } }).color?.id).toBe(
      'gitDecoration.modifiedResourceForeground',
    );
    expect(parentItem.description).not.toContain('Synced');
  });

  it('marks an older draft (not the current head) as Draft, not Synced', async () => {
    fxv.status.mockResolvedValue({ ok: true, payload: parentedHead(11, 3) });
    fxv.history.mockResolvedValue({
      ok: true,
      payload: {
        entries: [
          {
            commit: { branch: 'main', type: 'draft', revision: 11, draft_revision: 1 },
            timestamp_millis_since_epoch_utc: Date.now(),
            author_id: 'u1',
            author_display_name: 'Ada',
            author_details: { type: 'Local' },
          },
        ],
      },
    });

    const [draft] = (await provider.getChildren()) as CommitElement[];
    const draftItem = provider.getTreeItem(draft!);

    expect(draftItem.description).toContain('Draft');
    expect(draftItem.description).not.toContain('Synced');
    expect((draftItem.iconPath as { id: string }).id).toBe('git-commit');
    expect((draftItem.iconPath as { color?: { id: string } }).color?.id).toBe(
      'gitDecoration.modifiedResourceForeground',
    );
  });

  it('moves the Synced badge on the next refresh after goto changes the head, not sync_status', async () => {
    // Regression: sync_status.synced_revision only moves on an actual `fxv
    // sync`, so goto-ing to a draft parented elsewhere must not leave the
    // badge stuck on whatever was last synced.
    const commits = {
      ok: true,
      payload: {
        entries: [
          {
            commit: { branch: 'main', type: 'published', revision: 9 },
            timestamp_millis_since_epoch_utc: Date.now(),
            author_id: 'u1',
            author_display_name: 'Ada',
            author_details: { type: 'Local' },
          },
          {
            commit: { branch: 'main', type: 'published', revision: 11 },
            timestamp_millis_since_epoch_utc: Date.now(),
            author_id: 'u1',
            author_display_name: 'Ada',
            author_details: { type: 'Local' },
          },
        ],
      },
    };
    fxv.history.mockResolvedValue(commits);
    fxv.status.mockResolvedValue({ ok: true, payload: parentedHead(9) });

    const [at9] = (await provider.getChildren()) as CommitElement[];
    expect(provider.getTreeItem(at9!).description).toContain('Synced');

    // goto main.11.* happened; the CLI runner completed and history refreshed.
    fxv.status.mockResolvedValue({ ok: true, payload: parentedHead(11) });
    const [, at11] = (await provider.getChildren()) as CommitElement[];

    expect(provider.getTreeItem(at9!).description).not.toContain('Synced');
    expect(provider.getTreeItem(at11!).description).toContain('Synced');
  });

  it('leaves the description and icon plain when the status read fails', async () => {
    fxv.status.mockResolvedValue({ ok: false, message: 'boom', exitCode: 1 });
    fxv.history.mockResolvedValue({
      ok: true,
      payload: {
        entries: [
          {
            commit: { branch: 'main', type: 'published', revision: 11 },
            timestamp_millis_since_epoch_utc: Date.now(),
            author_id: 'u1',
            author_display_name: 'Ada',
            author_details: { type: 'Local' },
          },
        ],
      },
    });

    const [commit] = (await provider.getChildren()) as CommitElement[];
    const item = provider.getTreeItem(commit!);

    expect(item.description).not.toContain('Synced');
    expect((item.iconPath as { color?: unknown }).color).toBeUndefined();
  });

  it('returns no commits when history fails, rather than throwing', async () => {
    fxv.history.mockResolvedValue({ ok: false, message: 'boom', exitCode: 1 });

    const children = await provider.getChildren();

    expect(children).toEqual([]);
  });

  it('loads a commit node children from changeinfo', async () => {
    const commit: CommitElement = {
      kind: 'commit',
      commit: {
        commit: { branch: 'main', type: 'published', revision: 11 },
        timestamp_millis_since_epoch_utc: Date.now(),
        author_id: 'u1',
        author_display_name: 'Ada',
        author_details: { type: 'Local' },
      },
      spec: 'main.11',
    };
    fxv.changeinfo.mockResolvedValue({
      ok: true,
      payload: {
        commit: commit.commit.commit,
        timestamp_millis_since_epoch_utc: Date.now(),
        author_id: 'u1',
        author_display_name: 'Ada',
        author_details: { type: 'Local' },
        summary: { total_changed: 1, added: 1, modified: 0, deleted: 0 },
        changes: [{ path: 'src/a.txt', action: 'added' }],
      },
    });

    const children = await provider.getChildren(commit);

    expect(fxv.changeinfo).toHaveBeenCalledWith('main.11');
    expect(children).toEqual([
      {
        kind: 'change',
        commitSpec: 'main.11',
        previousCommitSpec: 'main.10',
        path: 'src/a.txt',
        action: 'added',
      },
    ]);
  });

  it('a change leaf has no children', async () => {
    const change = {
      kind: 'change' as const,
      commitSpec: 'main.11',
      path: 'a.txt',
      action: 'added' as const,
    };
    expect(await provider.getChildren(change)).toEqual([]);
  });

  it('getTreeItem builds an expandable item for a commit with a diff-opening command on a change', () => {
    const commit: CommitElement = {
      kind: 'commit',
      commit: {
        commit: { branch: 'main', type: 'published', revision: 11 },
        timestamp_millis_since_epoch_utc: Date.now(),
        author_id: 'u1',
        author_display_name: 'Ada',
        author_details: { type: 'Local' },
        description: 'Fix the thing',
      },
      spec: 'main.11',
    };
    const commitItem = provider.getTreeItem(commit);
    expect(commitItem.label).toBe('Fix the thing');
    expect(commitItem.contextValue).toBe('flexvaultHistoryCommit');

    const change = {
      kind: 'change' as const,
      commitSpec: 'main.11',
      path: 'src/a.txt',
      action: 'added' as const,
    };
    const changeItem = provider.getTreeItem(change);
    expect(changeItem.label).toBe('a.txt');
    expect((changeItem.command as { command: string }).command).toBe('flexvault.historyOpenChange');
  });

  it('getParent resolves a change leaf back to its owning commit, needed for TreeView.reveal', async () => {
    fxv.history.mockResolvedValue({
      ok: true,
      payload: {
        entries: [
          {
            commit: { branch: 'main', type: 'published', revision: 11 },
            timestamp_millis_since_epoch_utc: Date.now(),
            author_id: 'u1',
            author_display_name: 'Ada',
            author_details: { type: 'Local' },
            description: 'Fix the thing',
          },
        ],
      },
    });
    const [commit] = await provider.getChildren();

    expect(provider.getParent(commit as CommitElement)).toBeUndefined();

    const change = {
      kind: 'change' as const,
      commitSpec: 'main.11',
      path: 'a.txt',
      action: 'added' as const,
    };
    expect(provider.getParent(change)).toBe(commit);
  });

  it('refresh fires onDidChangeTreeData', () => {
    const listener = vi.fn();
    provider.onDidChangeTreeData(listener);
    provider.refresh();
    expect(listener).toHaveBeenCalledWith(undefined);
  });

  it('gives commit and change items a stable id, so expansion survives a refresh', async () => {
    fxv.history.mockResolvedValue({
      ok: true,
      payload: {
        entries: [
          {
            commit: { branch: 'main', type: 'published', revision: 11 },
            timestamp_millis_since_epoch_utc: Date.now(),
            author_id: 'u1',
            author_display_name: 'Ada',
            author_details: { type: 'Local' },
          },
        ],
      },
    });
    const [commit] = (await provider.getChildren()) as CommitElement[];
    expect(provider.getTreeItem(commit!).id).toBe('main.11');

    const change = {
      kind: 'change' as const,
      commitSpec: 'main.11',
      path: 'a/b.txt',
      action: 'added' as const,
    };
    expect(provider.getTreeItem(change).id).toBe('main.11::a/b.txt');
  });

  it('dispose tears down the change-data emitter', () => {
    provider.dispose();
    expect(() => provider.refresh()).not.toThrow();
  });

  describe('filtering', () => {
    const mixedEntries = [
      {
        commit: { branch: 'main', type: 'draft' as const, revision: 11, draft_revision: 2 },
        timestamp_millis_since_epoch_utc: Date.now(),
        author_id: 'u1',
        author_display_name: 'Ada',
        author_details: { type: 'Local' as const },
      },
      {
        commit: { branch: 'main', type: 'published' as const, revision: 11 },
        timestamp_millis_since_epoch_utc: Date.now(),
        author_id: 'u1',
        author_display_name: 'Ada',
        author_details: { type: 'Local' as const },
      },
      {
        commit: { branch: 'main', type: 'draft' as const, revision: 10, draft_revision: 1 },
        timestamp_millis_since_epoch_utc: Date.now(),
        author_id: 'u1',
        author_display_name: 'Ada',
        author_details: { type: 'Local' as const },
      },
    ];

    it('defaults to all filter and requests unfiltered history', async () => {
      expect(provider.getFilter()).toBe('all');
      fxv.history.mockResolvedValue({
        ok: true,
        payload: { entries: mixedEntries },
      });

      const children = await provider.getChildren();
      expect(fxv.history).toHaveBeenCalledWith({ count: 50 });
      expect(children).toHaveLength(3);
    });

    it('passes draftOnly flag and filters for draft revisions', async () => {
      provider.setFilter('draft');
      expect(provider.getFilter()).toBe('draft');

      fxv.history.mockResolvedValue({
        ok: true,
        payload: { entries: mixedEntries },
      });

      const children = (await provider.getChildren()) as CommitElement[];
      expect(fxv.history).toHaveBeenCalledWith({ count: 50, draftOnly: true });
      expect(children).toHaveLength(2);
      expect(children.every((c) => c.commit.commit.type === 'draft')).toBe(true);
    });

    it('passes publishedOnly flag and filters for published revisions', async () => {
      provider.setFilter('published');
      expect(provider.getFilter()).toBe('published');

      fxv.history.mockResolvedValue({
        ok: true,
        payload: { entries: mixedEntries },
      });

      const children = (await provider.getChildren()) as CommitElement[];
      expect(fxv.history).toHaveBeenCalledWith({ count: 50, publishedOnly: true });
      expect(children).toHaveLength(1);
      expect(children[0]?.spec).toBe('main.11');
      expect(children[0]?.commit.commit.type).toBe('published');
    });

    it('setFilter only triggers refresh when the filter value actually changes', () => {
      const listener = vi.fn();
      provider.onDidChangeTreeData(listener);

      provider.setFilter('all');
      expect(listener).not.toHaveBeenCalled();

      provider.setFilter('draft');
      expect(listener).toHaveBeenCalledTimes(1);

      provider.setFilter('draft');
      expect(listener).toHaveBeenCalledTimes(1);
    });
  });
});
