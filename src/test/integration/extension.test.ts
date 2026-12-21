import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import * as vscode from 'vscode';

import { LEDGER_GLOB } from '../../state/ledgerWatch';

const EXTENSION_ID = 'flexvault.flexvault-vscode';

suite('extension activation', () => {
  test('the extension is present', () => {
    assert.ok(vscode.extensions.getExtension(EXTENSION_ID));
  });

  test('it activates and registers its commands', async () => {
    const extension = vscode.extensions.getExtension(EXTENSION_ID);
    assert.ok(extension);
    await extension.activate();
    assert.strictEqual(extension.isActive, true);

    const commands = await vscode.commands.getCommands(true);
    for (const id of [
      'flexvault.showLog',
      'flexvault.refresh',
      'flexvault.publish',
      'flexvault.snapshot',
      'flexvault.sync',
      'flexvault.goto',
      'flexvault.branchSwitch',
      'flexvault.branchNew',
      'flexvault.openFile',
      'flexvault.revert',
      'flexvault.resolveMine',
      'flexvault.resolveTheirs',
      'flexvault.resolveUndo',
      'flexvault.login',
      'flexvault.logout',
      'flexvault.openSettings',
      'flexvault.openDocumentation',
      'flexvault.openWebsite',
      'flexvault.reportFeedback',
      'flexvault.historyShowChanges',
      'flexvault.historyGotoRevision',
      'flexvault.historyCopyRevision',
      'flexvault.historyOpenChange',
      'flexvault.historyRefresh',
    ]) {
      assert.ok(commands.includes(id), `missing command ${id}`);
    }
  });

  test('mutation commands handle execution without crashing on missing workspace or menu arguments', async () => {
    const extension = vscode.extensions.getExtension(EXTENSION_ID);
    assert.ok(extension);
    await extension.activate();

    // Invoking sync, publish, and snapshot with mock SCM arguments or undefined should not throw TypeErrors
    await assert.doesNotReject(async () => {
      await vscode.commands.executeCommand('flexvault.sync', { id: 'flexvault' });
    });

    await assert.doesNotReject(async () => {
      await vscode.commands.executeCommand('flexvault.publish', { id: 'flexvault' });
    });

    await assert.doesNotReject(async () => {
      await vscode.commands.executeCommand('flexvault.snapshot', { id: 'flexvault' });
    });
  });
});

suite('ledger watch', () => {
  test("VS Code's watcher reports a branch ledger rewrite", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fxv-ledger-'));
    const ledgers = path.join(root, '.fxv_workspace', 'published_repo', 'ledgers');
    fs.mkdirSync(ledgers, { recursive: true });
    const watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(vscode.Uri.file(root), LEDGER_GLOB),
    );
    try {
      const seen = new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('no watcher event')), 10_000);
        const done = (): void => {
          clearTimeout(timer);
          resolve();
        };
        watcher.onDidCreate(done);
        watcher.onDidChange(done);
      });
      // Give the watcher a moment to start before writing.
      await new Promise((r) => setTimeout(r, 1000));
      fs.writeFileSync(path.join(ledgers, 'branch.ledger'), 'x');
      await seen;
    } finally {
      watcher.dispose();
      fs.rmSync(root, { recursive: true, force: true });
    }
  }).timeout(15_000);
});
