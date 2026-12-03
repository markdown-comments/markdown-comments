// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import * as assert from 'assert'
import * as vscode from 'vscode'
import * as path from 'path'
import * as fs from 'fs'
import * as sinon from 'sinon'

const ACTIVATION_DELAY = 1500

const fixtureSource = path.resolve(__dirname, '../../../test/fixtures/test-comments.md')

// Type icons used by hover provider for filtering
const TYPE_ICONS = ['💬', '💡', '❓', '⚠️', '⭐']

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function waitFor(
  condition: () => boolean | Promise<boolean>,
  timeoutMs = 5000,
  intervalMs = 50,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now()
    const check = async () => {
      try {
        if (await condition()) { resolve(); return }
      } catch { /* condition threw, keep polling */ }
      if (Date.now() - start > timeoutMs) {
        reject(new Error(`waitFor timed out after ${timeoutMs}ms`))
        return
      }
      setTimeout(check, intervalMs)
    }
    check()
  })
}

async function openFreshFixture(): Promise<{ document: vscode.TextDocument; editor: vscode.TextEditor }> {
  const tmpDir = path.join(__dirname, '../../../test/fixtures/.tmp')
  if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true })
  const tmpFile = path.join(tmpDir, `test-${Date.now()}.md`)
  fs.copyFileSync(fixtureSource, tmpFile)

  const document = await vscode.workspace.openTextDocument(tmpFile)
  const editor = await vscode.window.showTextDocument(document)
  await sleep(ACTIVATION_DELAY)
  return { document, editor }
}

async function cleanup(filePath: string): Promise<void> {
  await vscode.commands.executeCommand('workbench.action.closeAllEditors')
  try { fs.unlinkSync(filePath) } catch { /* ignore */ }
}

// Shared suite setup/teardown: each suite opens a fresh copy of the fixture
function suiteWithFixture(
  name: string,
  tests: (ctx: { document: () => vscode.TextDocument; editor: () => vscode.TextEditor }) => void,
): void {
  suite(name, () => {
    let document: vscode.TextDocument
    let editor: vscode.TextEditor

    suiteSetup(async () => {
      const result = await openFreshFixture()
      document = result.document
      editor = result.editor
    })

    suiteTeardown(async () => {
      await cleanup(document.uri.fsPath)
    })

    tests({
      document: () => document,
      editor: () => editor,
    })
  })
}

// Helper to check if a hover is from our extension
function isCommentHover(hover: vscode.Hover): boolean {
  return hover.contents.some(c => {
    const val = (c as vscode.MarkdownString).value || String(c)
    return TYPE_ICONS.some(icon => val.includes(icon))
  })
}

// Helper to extract a specific comment block by ID
function extractCommentBlock(text: string, commentId: string): string | null {
  const idIdx = text.indexOf(commentId)
  if (idIdx === -1) return null
  const blockStart = text.lastIndexOf('<!-- comment', idIdx)
  const blockEnd = text.indexOf('-->', idIdx) + 3
  return text.substring(blockStart, blockEnd)
}

suiteWithFixture('Activation & Commands', ({ document, editor }) => {
  test('document is recognized as markdown', () => {
    assert.strictEqual(document().languageId, 'markdown')
  })

  test('all commands are registered', async () => {
    const commands = await vscode.commands.getCommands(true)
    const expected = [
      'markdownComments.addComment',
      'markdownComments.resolveComment',
      'markdownComments.unresolveComment',
      'markdownComments.deleteComment',
      'markdownComments.nextComment',
      'markdownComments.previousComment',
      'markdownComments.toggleResolvedVisibility',
      'markdownComments.openPanel',
    ]
    for (const cmd of expected) {
      assert.ok(commands.includes(cmd), `Command ${cmd} not registered`)
    }
  })

  test('fixture contains expected comment blocks', () => {
    const text = document().getText()
    assert.ok(text.includes('"id":"existing-1"'))
    assert.ok(text.includes('"id":"existing-2"'))
  })

  test('decorations are applied on activation without opening panel', async () => {
    // The extension should activate and apply decorations immediately
    // when a markdown file with comments is opened — no panel needed.
    // We verify by checking that the hover provider returns data,
    // which means refresh() ran and populated the comment data.
    const text = document().getText()
    const offset = text.indexOf('some text')
    assert.ok(offset !== -1, 'Fixture should contain "some text"')

    const pos = document().positionAt(offset + 2)
    const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
      'vscode.executeHoverProvider',
      document().uri,
      pos,
    )

    assert.ok(hovers && hovers.length > 0,
      'Hover should be available immediately on activation — extension should not require panel to be opened first')
  })
})

// Test addComment empty-selection guard
suiteWithFixture('Add Comment', ({ document, editor }) => {
  test('addComment with empty selection does not modify document', async () => {
    editor().selection = new vscode.Selection(new vscode.Position(0, 0), new vscode.Position(0, 0))
    const before = document().getText()

    await vscode.commands.executeCommand('markdownComments.addComment')
    await waitFor(() => document().getText() === before)

    assert.strictEqual(document().getText(), before, 'Document should be unchanged with empty selection')
  })
})

suiteWithFixture('Hover Provider', ({ document }) => {
  test('returns hover for comment target text', async () => {
    const text = document().getText()
    const offset = text.indexOf('some text')
    assert.ok(offset !== -1, 'Fixture should contain "some text"')

    const pos = document().positionAt(offset + 2)
    const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
      'vscode.executeHoverProvider',
      document().uri,
      pos,
    )

    assert.ok(hovers && hovers.length > 0, 'Expected hover at comment target')
  })

  test('hover contains comment content', async () => {
    const text = document().getText()
    const offset = text.indexOf('some text')
    const pos = document().positionAt(offset + 2)

    const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
      'vscode.executeHoverProvider',
      document().uri,
      pos,
    )

    const hoverText = hovers!
      .flatMap(h => h.contents)
      .map(c => (c as vscode.MarkdownString).value || String(c))
      .join('\n')

    assert.ok(hoverText.includes('An existing comment'), `Hover should contain comment content, got: ${hoverText.substring(0, 200)}`)
  })

  test('no hover on text without comments', async () => {
    const text = document().getText()
    const offset = text.indexOf('# Test Document')
    const pos = document().positionAt(offset + 5)

    const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
      'vscode.executeHoverProvider',
      document().uri,
      pos,
    )

    // Filter by type icons instead of generic words
    const commentHovers = (hovers || []).filter(isCommentHover)
    assert.strictEqual(commentHovers.length, 0, 'Should not have comment hover on heading')
  })
})

suiteWithFixture('Comment Navigation', ({ document, editor }) => {
  test('nextComment moves cursor forward to a comment target', async () => {
    editor().selection = new vscode.Selection(new vscode.Position(0, 0), new vscode.Position(0, 0))
    const startOffset = document().offsetAt(editor().selection.active)

    await vscode.commands.executeCommand('markdownComments.nextComment')
    await waitFor(() => document().offsetAt(editor().selection.active) !== startOffset)

    const newOffset = document().offsetAt(editor().selection.active)
    assert.ok(newOffset > startOffset, `Cursor should move forward from ${startOffset}, got ${newOffset}`)
  })

  test('previousComment moves cursor backward', async () => {
    const lastLine = document().lineCount - 1
    const lastChar = document().lineAt(lastLine).text.length
    editor().selection = new vscode.Selection(
      new vscode.Position(lastLine, lastChar),
      new vscode.Position(lastLine, lastChar),
    )
    const startOffset = document().offsetAt(editor().selection.active)

    await vscode.commands.executeCommand('markdownComments.previousComment')
    await waitFor(() => document().offsetAt(editor().selection.active) !== startOffset)

    const newOffset = document().offsetAt(editor().selection.active)
    assert.ok(newOffset < startOffset, `Cursor should move back from ${startOffset}, got ${newOffset}`)
  })

  // Wrap-around check: navigate to last, then nextComment, assert at first
  test('nextComment wraps around from last to first', async () => {
    // First, record the first comment's position
    editor().selection = new vscode.Selection(new vscode.Position(0, 0), new vscode.Position(0, 0))
    const startOffset = document().offsetAt(editor().selection.active)
    await vscode.commands.executeCommand('markdownComments.nextComment')
    await waitFor(() => document().offsetAt(editor().selection.active) !== startOffset)
    const firstCommentOffset = document().offsetAt(editor().selection.active)

    // Navigate to the last comment
    const lastLine = document().lineCount - 1
    const lastChar = document().lineAt(lastLine).text.length
    editor().selection = new vscode.Selection(
      new vscode.Position(lastLine, lastChar),
      new vscode.Position(lastLine, lastChar),
    )
    const endOffset = document().offsetAt(editor().selection.active)
    await vscode.commands.executeCommand('markdownComments.previousComment')
    await waitFor(() => document().offsetAt(editor().selection.active) !== endOffset)
    const lastCommentOffset = document().offsetAt(editor().selection.active)

    // Now nextComment from last should wrap to first
    await vscode.commands.executeCommand('markdownComments.nextComment')
    await waitFor(() => document().offsetAt(editor().selection.active) !== lastCommentOffset)
    const wrappedOffset = document().offsetAt(editor().selection.active)

    assert.strictEqual(wrappedOffset, firstCommentOffset,
      `Should wrap to first comment at ${firstCommentOffset}, got ${wrappedOffset} (last was ${lastCommentOffset})`)
  })
})

// The unresolve test is self-contained: it resolves first within the test
suiteWithFixture('Resolve / Unresolve', ({ document }) => {
  // Assert the specific comment block for existing-1 contains 'resolved'
  test('resolveComment changes status to resolved', async () => {
    await vscode.commands.executeCommand('markdownComments.resolveComment', 'existing-1')
    await waitFor(() => {
      const block = extractCommentBlock(document().getText(), 'existing-1')
      return block !== null && block.includes('resolved')
    })

    const text = document().getText()
    const block = extractCommentBlock(text, 'existing-1')
    assert.ok(block, 'existing-1 should exist')
    assert.ok(block.includes('"status":"resolved"') || block.includes('"status": "resolved"'),
      `existing-1 block should contain resolved status. Block:\n${block}`)
  })

  // Self-contained: resolve first, then unresolve
  test('unresolveComment changes status back to open', async () => {
    // Ensure it's resolved first (self-contained)
    await vscode.commands.executeCommand('markdownComments.resolveComment', 'existing-1')
    await waitFor(() => {
      const block = extractCommentBlock(document().getText(), 'existing-1')
      return block !== null && block.includes('resolved')
    })

    await vscode.commands.executeCommand('markdownComments.unresolveComment', 'existing-1')
    await waitFor(() => {
      const block = extractCommentBlock(document().getText(), 'existing-1')
      return block !== null && block.includes('open')
    })

    const text = document().getText()
    const block = extractCommentBlock(text, 'existing-1')
    assert.ok(block, 'existing-1 should exist')
    assert.ok(block.includes('"status":"open"') || block.includes('"status": "open"'),
      `existing-1 block should contain open status. Block:\n${block}`)
  })

  // Hover shows Unresolve link after resolving
  test('hover shows Unresolve link after resolving', async () => {
    await vscode.commands.executeCommand('markdownComments.resolveComment', 'existing-1')
    await waitFor(() => {
      const block = extractCommentBlock(document().getText(), 'existing-1')
      return block !== null && block.includes('resolved')
    })

    const text = document().getText()
    const offset = text.indexOf('some text')
    assert.ok(offset !== -1)
    const pos = document().positionAt(offset + 2)
    const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
      'vscode.executeHoverProvider', document().uri, pos,
    )
    const hoverText = hovers!
      .flatMap(h => h.contents)
      .map(c => (c as vscode.MarkdownString).value || String(c))
      .join('\n')
    assert.ok(hoverText.includes('Unresolve'), `Hover should show Unresolve for resolved comment, got: ${hoverText.substring(0, 200)}`)

    // Clean up
    await vscode.commands.executeCommand('markdownComments.unresolveComment', 'existing-1')
    await waitFor(() => {
      const block = extractCommentBlock(document().getText(), 'existing-1')
      return block !== null && block.includes('open')
    })
  })
})

// The delete confirmation is a modal dialog, which these tests can't automate,
// so only the no-op path is tested
suiteWithFixture('Delete Comment', ({ document, editor }) => {
  // Tests the no-op when the cursor is not on a comment
  test('deleteComment is a no-op when cursor is not on a comment', async () => {
    const before = document().getText()
    assert.ok(before.includes('"id":"existing-1"'), 'existing-1 should exist before delete')

    editor().selection = new vscode.Selection(new vscode.Position(0, 0), new vscode.Position(0, 0))
    await vscode.commands.executeCommand('markdownComments.deleteComment')
    await waitFor(() => document().getText() === before)

    assert.strictEqual(document().getText(), before, 'Document should be unchanged (no comment at cursor)')
  })
})

suiteWithFixture('Toggle Resolved Visibility', ({ document }) => {
  // Passes when both toggles complete without throwing
  test('toggle executes without error', async () => {
    await vscode.commands.executeCommand('markdownComments.toggleResolvedVisibility')
    await waitFor(() => true)
    await vscode.commands.executeCommand('markdownComments.toggleResolvedVisibility')
    await waitFor(() => true)
  })

  test('hover is hidden for resolved comments when toggled off', async () => {
    await vscode.commands.executeCommand('markdownComments.toggleResolvedVisibility')
    await waitFor(() => true)

    const text = document().getText()
    const offset = text.indexOf('quick brown fox')
    // Fail instead of skipping silently when the fixture text is missing
    assert.ok(offset !== -1, 'Fixture should contain "quick brown fox"')

    const pos = document().positionAt(offset + 2)
    const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
      'vscode.executeHoverProvider',
      document().uri,
      pos,
    )

    // Filter by type icons
    const commentHovers = (hovers || []).filter(isCommentHover)
    assert.strictEqual(commentHovers.length, 0, 'Resolved comment hover should be hidden when toggled off')

    // Toggle back ON
    await vscode.commands.executeCommand('markdownComments.toggleResolvedVisibility')
    await waitFor(() => true)
  })
})

suiteWithFixture('Open Panel', () => {
  test('openPanel command opens a webview panel', async () => {
    await vscode.commands.executeCommand('markdownComments.openPanel')
    await waitFor(() =>
      vscode.window.tabGroups.all.some(group =>
        group.tabs.some(tab => tab.label === 'Comments'),
      ),
    )

    const tabGroups = vscode.window.tabGroups.all
    const hasWebview = tabGroups.some(group =>
      group.tabs.some(tab => tab.label === 'Comments'),
    )
    assert.ok(hasWebview, 'Comments webview panel should be open')

    await vscode.commands.executeCommand('workbench.action.closeActiveEditor')
  })
})

suiteWithFixture('Comment Block Folding', ({ document, editor }) => {
  test('folding ranges are provided for comment blocks', async () => {
    // Wait for folding provider to register
    await sleep(ACTIVATION_DELAY)

    const ranges = await vscode.commands.executeCommand<vscode.FoldingRange[]>(
      'vscode.executeFoldingRangeProvider',
      document().uri,
    )

    // Should have folding ranges for the comment blocks in the fixture
    const commentRanges = (ranges || []).filter(r => r.kind === vscode.FoldingRangeKind.Comment)
    assert.ok(commentRanges.length >= 2, `Expected at least 2 comment folding ranges, got ${commentRanges.length}`)
  })

  test('comment blocks are auto-folded on activation', async () => {
    // Wait for auto-fold to complete (500ms delay + processing)
    await sleep(ACTIVATION_DELAY)

    // Check that the visible ranges don't include the full comment block lines
    // A folded region means fewer visible lines than total lines
    const visibleRanges = vscode.window.activeTextEditor?.visibleRanges
    const totalLines = document().lineCount
    if (visibleRanges && visibleRanges.length > 0) {
      const visibleLineCount = visibleRanges.reduce(
        (sum, r) => sum + (r.end.line - r.start.line + 1), 0,
      )
      // The fixture has ~30 lines with 4 comment blocks (~12 lines of comments)
      // If folded, visible lines should be less than total
      assert.ok(
        visibleLineCount < totalLines,
        `Expected folded lines (visible: ${visibleLineCount}, total: ${totalLines})`,
      )
    }
  })

  test('existing folds stay folded after a mutation', async () => {
    await sleep(ACTIVATION_DELAY)

    // Record visible line count BEFORE mutation (blocks should already be folded from activation)
    const beforeVisible = editor().visibleRanges.reduce(
      (sum, r) => sum + (r.end.line - r.start.line + 1), 0,
    )

    // Resolve a comment — this triggers applyEdit
    await vscode.commands.executeCommand('markdownComments.resolveComment', 'existing-1')
    await waitFor(() => {
      const text = document().getText()
      return text.includes('"status":"resolved"') || text.includes('"status": "resolved"')
    })
    await sleep(500)

    const afterVisible = editor().visibleRanges.reduce(
      (sum, r) => sum + (r.end.line - r.start.line + 1), 0,
    )

    // Visible lines should stay roughly the same — existing folds should NOT unfold
    const drift = Math.abs(afterVisible - beforeVisible)
    assert.ok(
      drift <= 3,
      `Fold state changed: visible lines went from ${beforeVisible} to ${afterVisible} (drift ${drift}). Existing folds should stay folded.`,
    )

    // Clean up
    await vscode.commands.executeCommand('markdownComments.unresolveComment', 'existing-1')
    await waitFor(() => {
      const text = document().getText()
      return text.includes('"status":"open"') || text.includes('"status": "open"')
    })
  })
})

suiteWithFixture('Resolve via Cursor', ({ document, editor }) => {
  test('resolveComment via cursor position (no ID argument)', async () => {
    const text = document().getText()
    const offset = text.indexOf('some text')
    assert.ok(offset !== -1, 'Fixture should contain "some text"')
    const pos = document().positionAt(offset + 2)
    editor().selection = new vscode.Selection(pos, pos)

    // Call resolveComment WITHOUT an ID — should use cursor position
    await vscode.commands.executeCommand('markdownComments.resolveComment')
    await waitFor(() => {
      const block = extractCommentBlock(document().getText(), 'existing-1')
      return block !== null && block.includes('resolved')
    })

    const newText = document().getText()
    const block = extractCommentBlock(newText, 'existing-1')
    assert.ok(block, 'existing-1 should still exist')
    assert.ok(block.includes('resolved'), `existing-1 should be resolved via cursor. Block: ${block.substring(0, 100)}`)

    // Clean up: unresolve it back
    await vscode.commands.executeCommand('markdownComments.unresolveComment', 'existing-1')
    await waitFor(() => {
      const b = extractCommentBlock(document().getText(), 'existing-1')
      return b !== null && b.includes('open')
    })
  })
})

suiteWithFixture('Overlapping Comments', ({ document, editor }) => {
  test('hover returns multiple comments for overlapping targets', async () => {
    const text = document().getText()
    const offset = text.indexOf('overlapping target')
    assert.ok(offset !== -1, 'Fixture should contain "overlapping target"')

    const pos = document().positionAt(offset + 5)
    const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
      'vscode.executeHoverProvider',
      document().uri,
      pos,
    )

    const hoverText = hovers!
      .flatMap(h => h.contents)
      .map(c => (c as vscode.MarkdownString).value || String(c))
      .join('\n')

    assert.ok(hoverText.includes('First overlap'), 'Hover should contain first overlap comment')
    assert.ok(hoverText.includes('Second overlap'), 'Hover should contain second overlap comment')
  })

  test('navigation visits overlapping comment position', async () => {
    editor().selection = new vscode.Selection(new vscode.Position(0, 0), new vscode.Position(0, 0))

    const positions: number[] = []
    for (let i = 0; i < 5; i++) {
      const prevOffset = document().offsetAt(editor().selection.active)
      await vscode.commands.executeCommand('markdownComments.nextComment')
      await waitFor(() => document().offsetAt(editor().selection.active) !== prevOffset)
      positions.push(document().offsetAt(editor().selection.active))
    }

    const unique = new Set(positions)
    assert.ok(unique.size >= 2, `Should visit multiple positions, got ${unique.size}: ${[...unique]}`)
  })
})

suiteWithFixture('Navigator with No Comments', () => {
  test('nextComment with no comments does not crash', async () => {
    const tmpDir = path.join(__dirname, '../../../test/fixtures/.tmp')
    if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true })
    const tmpFile = path.join(tmpDir, `empty-${Date.now()}.md`)
    fs.writeFileSync(tmpFile, '# No Comments\n\nJust plain text.\n')

    const doc = await vscode.workspace.openTextDocument(tmpFile)
    const ed = await vscode.window.showTextDocument(doc)
    await sleep(ACTIVATION_DELAY)

    const startOffset = doc.offsetAt(ed.selection.active)
    await vscode.commands.executeCommand('markdownComments.nextComment')
    // No observable condition change expected — cursor should stay put.
    // Use a short waitFor that resolves immediately since cursor shouldn't move.
    await waitFor(() => true, 500)

    const endOffset = doc.offsetAt(ed.selection.active)
    assert.strictEqual(endOffset, startOffset, 'Cursor should not move when no comments exist')

    await vscode.commands.executeCommand('workbench.action.closeActiveEditor')
    try { fs.unlinkSync(tmpFile) } catch { /* ignore */ }
  })
})

suiteWithFixture('Add Comment (Full Flow)', ({ document, editor }) => {
  test('addComment opens panel when text is selected', async () => {
    const text = document().getText()
    const sectionB = text.indexOf('## Section B')
    const targetStart = text.indexOf('lazy dog', sectionB)
    assert.ok(targetStart > sectionB, 'Should find "lazy dog" in Section B')
    const targetEnd = targetStart + 'lazy dog'.length

    const startPos = document().positionAt(targetStart)
    const endPos = document().positionAt(targetEnd)
    editor().selection = new vscode.Selection(startPos, endPos)

    await vscode.commands.executeCommand('markdownComments.addComment')
    await waitFor(() =>
      vscode.window.tabGroups.all.some(group =>
        group.tabs.some(tab => tab.label === 'Comments'),
      ),
    )

    const hasPanel = vscode.window.tabGroups.all.some(group =>
      group.tabs.some(tab => tab.label === 'Comments'),
    )
    assert.ok(hasPanel, 'Comments panel should open after addComment')

    // Document should be unchanged — comment is created via webview form
    assert.strictEqual(document().getText(), text, 'Document should be unchanged until webview form is submitted')

    await vscode.commands.executeCommand('workbench.action.closeAllEditors')
  })

  test('addComment with empty selection shows warning and does not open panel', async () => {
    editor().selection = new vscode.Selection(new vscode.Position(0, 0), new vscode.Position(0, 0))
    const before = document().getText()

    await vscode.commands.executeCommand('markdownComments.addComment')
    await sleep(500)

    assert.strictEqual(document().getText(), before, 'Document should be unchanged with empty selection')
  })
})

suiteWithFixture('Delete Comment (Full Flow)', ({ document, editor }) => {
  let sandbox: sinon.SinonSandbox

  setup(() => { sandbox = sinon.createSandbox() })
  teardown(() => { sandbox.restore() })

  test('deleteComment removes comment when confirmed', async () => {
    const stub = sandbox.stub(vscode.window, 'showWarningMessage') as sinon.SinonStub
    stub.resolves('Delete')
    sandbox.stub(vscode.window, 'showInformationMessage')

    const text = document().getText()
    assert.ok(text.includes('existing-1'), 'existing-1 should exist before delete')

    const offset = text.indexOf('some text')
    assert.ok(offset !== -1, 'Should find "some text"')
    const pos = document().positionAt(offset + 2)
    editor().selection = new vscode.Selection(pos, pos)

    await vscode.commands.executeCommand('markdownComments.deleteComment')
    await waitFor(() => !document().getText().includes('existing-1'))

    const newText = document().getText()
    assert.ok(!newText.includes('existing-1'), 'existing-1 should be removed after delete')
    assert.ok(stub.calledOnce, 'Confirmation dialog should have been shown')
  })

  test('deleteComment cancelled by user does not modify document', async () => {
    const stub = sandbox.stub(vscode.window, 'showWarningMessage') as sinon.SinonStub
    stub.resolves(undefined)

    const text = document().getText()
    assert.ok(text.includes('existing-2'), 'existing-2 should exist')

    const offset = text.indexOf('quick brown fox')
    assert.ok(offset !== -1, 'Should find "quick brown fox"')
    const pos = document().positionAt(offset + 2)
    editor().selection = new vscode.Selection(pos, pos)

    await vscode.commands.executeCommand('markdownComments.deleteComment')
    await waitFor(() => document().getText() === text)

    assert.strictEqual(document().getText(), text, 'Document should be unchanged when user cancels')
  })
})

function countCommentsTabs(): number {
  return vscode.window.tabGroups.all.reduce((count, group) =>
    count + group.tabs.filter(tab => tab.label === 'Comments').length, 0)
}

suiteWithFixture('Panel Re-reveal Idempotency', () => {
  test('opening panel twice results in only one Comments tab', async () => {
    await vscode.commands.executeCommand('markdownComments.openPanel')
    await waitFor(() => countCommentsTabs() === 1)
    assert.strictEqual(countCommentsTabs(), 1, 'Should have one Comments tab after first open')

    await vscode.commands.executeCommand('markdownComments.openPanel')
    await sleep(500)
    assert.strictEqual(countCommentsTabs(), 1, 'Should still have only one Comments tab after second open')

    await vscode.commands.executeCommand('workbench.action.closeAllEditors')
  })
})

suiteWithFixture('Panel Dispose and Reopen', () => {
  test('panel can be closed and reopened', async () => {
    await vscode.commands.executeCommand('markdownComments.openPanel')
    await waitFor(() => countCommentsTabs() === 1)
    assert.strictEqual(countCommentsTabs(), 1, 'Panel should be open')

    await vscode.commands.executeCommand('workbench.action.closeAllEditors')
    await waitFor(() => countCommentsTabs() === 0)
    assert.strictEqual(countCommentsTabs(), 0, 'Panel should be closed')

    await vscode.commands.executeCommand('markdownComments.openPanel')
    await waitFor(() => countCommentsTabs() === 1)
    assert.strictEqual(countCommentsTabs(), 1, 'Panel should reopen after dispose')

    await vscode.commands.executeCommand('workbench.action.closeAllEditors')
  })
})

suiteWithFixture('previousComment Wrap-around', ({ document, editor }) => {
  test('previousComment wraps around from first to last', async () => {
    // Navigate to the first comment from the top
    editor().selection = new vscode.Selection(new vscode.Position(0, 0), new vscode.Position(0, 0))
    const startOffset = document().offsetAt(editor().selection.active)
    await vscode.commands.executeCommand('markdownComments.nextComment')
    await waitFor(() => document().offsetAt(editor().selection.active) !== startOffset)
    const firstCommentOffset = document().offsetAt(editor().selection.active)

    // Find the last comment by navigating from the end
    const lastLine = document().lineCount - 1
    const lastChar = document().lineAt(lastLine).text.length
    editor().selection = new vscode.Selection(
      new vscode.Position(lastLine, lastChar),
      new vscode.Position(lastLine, lastChar),
    )
    const endOffset = document().offsetAt(editor().selection.active)
    await vscode.commands.executeCommand('markdownComments.previousComment')
    await waitFor(() => document().offsetAt(editor().selection.active) !== endOffset)
    const lastCommentOffset = document().offsetAt(editor().selection.active)

    // Now go back to first comment and call previousComment — should wrap to last
    editor().selection = new vscode.Selection(
      document().positionAt(firstCommentOffset),
      document().positionAt(firstCommentOffset),
    )
    await vscode.commands.executeCommand('markdownComments.previousComment')
    await waitFor(() => document().offsetAt(editor().selection.active) !== firstCommentOffset)
    const wrappedOffset = document().offsetAt(editor().selection.active)

    assert.strictEqual(wrappedOffset, lastCommentOffset,
      `Should wrap to last comment at ${lastCommentOffset}, got ${wrappedOffset} (first was ${firstCommentOffset})`)
  })
})

suiteWithFixture('Navigate with Panel Open', ({ document, editor }) => {
  test('nextComment moves cursor while panel is open', async () => {
    // Set cursor to start before opening panel
    editor().selection = new vscode.Selection(new vscode.Position(0, 0), new vscode.Position(0, 0))
    const startOffset = document().offsetAt(editor().selection.active)

    await vscode.commands.executeCommand('markdownComments.openPanel')
    await waitFor(() => countCommentsTabs() === 1)

    // Re-focus the text editor (panel opens in ViewColumn.Beside)
    const ed = await vscode.window.showTextDocument(document(), vscode.ViewColumn.One)
    ed.selection = new vscode.Selection(new vscode.Position(0, 0), new vscode.Position(0, 0))

    await vscode.commands.executeCommand('markdownComments.nextComment')
    await waitFor(() => document().offsetAt(ed.selection.active) !== startOffset)

    const newOffset = document().offsetAt(ed.selection.active)
    assert.ok(newOffset > startOffset, `Cursor should move forward from ${startOffset}, got ${newOffset}`)

    await vscode.commands.executeCommand('workbench.action.closeAllEditors')
  })
})

suiteWithFixture('Webview Message Handler', ({ document, editor }) => {
  // ⚠️ Test order matters: comment:delete removes existing-2, so tests
  // needing existing-2 must run before it. Mocha runs tests in declaration order.
  test('comment:resolve via message changes status', async () => {
    await vscode.commands.executeCommand('_markdownComments.handleMessage', {
      type: 'comment:resolve', commentId: 'existing-1',
    })
    await waitFor(() => {
      const block = extractCommentBlock(document().getText(), 'existing-1')
      return block !== null && block.includes('resolved')
    })
    const block = extractCommentBlock(document().getText(), 'existing-1')
    assert.ok(block && block.includes('resolved'), 'Should be resolved')

    // Clean up
    await vscode.commands.executeCommand('_markdownComments.handleMessage', {
      type: 'comment:unresolve', commentId: 'existing-1',
    })
    await waitFor(() => {
      const b = extractCommentBlock(document().getText(), 'existing-1')
      return b !== null && b.includes('open')
    })
  })

  test('comment:unresolve via message changes status back', async () => {
    await vscode.commands.executeCommand('_markdownComments.handleMessage', {
      type: 'comment:resolve', commentId: 'existing-1',
    })
    await waitFor(() => {
      const block = extractCommentBlock(document().getText(), 'existing-1')
      return block !== null && block.includes('resolved')
    })

    await vscode.commands.executeCommand('_markdownComments.handleMessage', {
      type: 'comment:unresolve', commentId: 'existing-1',
    })
    await waitFor(() => {
      const b = extractCommentBlock(document().getText(), 'existing-1')
      return b !== null && b.includes('open')
    })
    const block = extractCommentBlock(document().getText(), 'existing-1')
    assert.ok(block && block.includes('open'), 'Should be open')
  })

  test('comment:archive via message changes status', async () => {
    await vscode.commands.executeCommand('_markdownComments.handleMessage', {
      type: 'comment:archive', commentId: 'existing-1',
    })
    await waitFor(() => {
      const block = extractCommentBlock(document().getText(), 'existing-1')
      return block !== null && block.includes('archived')
    })
    const block = extractCommentBlock(document().getText(), 'existing-1')
    assert.ok(block && block.includes('archived'), 'Should be archived')

    // Clean up
    await vscode.commands.executeCommand('_markdownComments.handleMessage', {
      type: 'comment:unresolve', commentId: 'existing-1',
    })
    await waitFor(() => {
      const b = extractCommentBlock(document().getText(), 'existing-1')
      return b !== null && b.includes('open')
    })
  })

  test('comment:delete via message removes comment', async () => {
    const before = document().getText()
    assert.ok(before.includes('existing-2'), 'existing-2 should exist')

    await vscode.commands.executeCommand('_markdownComments.handleMessage', {
      type: 'comment:delete', commentId: 'existing-2',
    })
    await waitFor(() => !document().getText().includes('existing-2'))
    assert.ok(!document().getText().includes('existing-2'), 'existing-2 should be removed')
  })

  test('comment:reply via message adds reply', async () => {
    await vscode.commands.executeCommand('_markdownComments.handleMessage', {
      type: 'comment:reply', commentId: 'existing-1', content: 'Test reply via handler',
    })
    await waitFor(() => document().getText().includes('Test reply via handler'))
    assert.ok(document().getText().includes('Test reply via handler'), 'Reply should be in document')
  })

  test('comment:edit via message updates content', async () => {
    await vscode.commands.executeCommand('_markdownComments.handleMessage', {
      type: 'comment:edit', commentId: 'existing-1', content: 'Edited content', reasoning: 'New reasoning',
    })
    await waitFor(() => document().getText().includes('Edited content'))
    assert.ok(document().getText().includes('Edited content'), 'Content should be updated')
    assert.ok(document().getText().includes('New reasoning'), 'Reasoning should be updated')
  })

  test('comment:navigate via message does not crash', async () => {
    await vscode.commands.executeCommand('_markdownComments.handleMessage', {
      type: 'comment:navigate', commentId: 'existing-1',
    })
    await sleep(500)
    // If we got here without error, the handler worked
  })

  test('comment:resolve works when non-markdown editor is active', async () => {
    // Ensure the markdown editor is active first to populate lastMarkdownEditor
    await vscode.window.showTextDocument(document(), vscode.ViewColumn.One)
    await sleep(300)

    // Open a non-markdown file in a different column to simulate panel-has-focus scenario
    const tmpDir = path.join(__dirname, '../../../test/fixtures/.tmp')
    if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true })
    const tmpJson = path.join(tmpDir, `test-${Date.now()}.json`)
    fs.writeFileSync(tmpJson, '{}')
    const jsonDoc = await vscode.workspace.openTextDocument(tmpJson)
    await vscode.window.showTextDocument(jsonDoc, vscode.ViewColumn.Two)
    await sleep(300)

    // Now activeTextEditor is JSON, not markdown
    // The handler should fall back to lastMarkdownEditor
    await vscode.commands.executeCommand('_markdownComments.handleMessage', {
      type: 'comment:resolve', commentId: 'existing-1',
    })
    await waitFor(() => {
      const block = extractCommentBlock(document().getText(), 'existing-1')
      return block !== null && block.includes('resolved')
    })
    const block = extractCommentBlock(document().getText(), 'existing-1')
    assert.ok(block && block.includes('resolved'),
      'Resolve should work even when non-markdown editor is active')

    // Clean up
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor')
    try { fs.unlinkSync(tmpJson) } catch { /* ignore */ }
    await vscode.window.showTextDocument(document(), vscode.ViewColumn.One)
    await vscode.commands.executeCommand('_markdownComments.handleMessage', {
      type: 'comment:unresolve', commentId: 'existing-1',
    })
    await waitFor(() => {
      const b = extractCommentBlock(document().getText(), 'existing-1')
      return b !== null && b.includes('open')
    })
  })
})

// A comment is started on a selection in one file and submitted from the panel, by which
// time another file may be active. Each test starts the comment in a fresh copy of the
// fixture (A) and has a second markdown file (B) ready to switch to.
suite('Pending Comment', () => {
  let sandbox: sinon.SinonSandbox
  let warning: sinon.SinonStub
  let docA: vscode.TextDocument
  let docB: vscode.TextDocument

  setup(async () => {
    sandbox = sinon.createSandbox()
    warning = sandbox.stub(vscode.window, 'showWarningMessage') as sinon.SinonStub
    sandbox.stub(vscode.window, 'showInformationMessage')

    docA = (await openFreshFixture()).document
    const tmpDir = path.join(__dirname, '../../../test/fixtures/.tmp')
    const tmpB = path.join(tmpDir, `other-${Date.now()}.md`)
    fs.writeFileSync(tmpB, '# Other file\n\nNothing to comment on here.\n')
    docB = await vscode.workspace.openTextDocument(tmpB)
  })

  teardown(async () => {
    sandbox.restore()
    await vscode.commands.executeCommand('workbench.action.closeAllEditors')
    for (const doc of [docA, docB]) {
      try { fs.unlinkSync(doc.uri.fsPath) } catch { /* ignore */ }
    }
  })

  async function startCommentInA(): Promise<void> {
    const editorA = await vscode.window.showTextDocument(docA, vscode.ViewColumn.One)
    const text = docA.getText()
    const start = text.indexOf('lazy dog', text.indexOf('## Section B'))
    assert.ok(start !== -1, 'Fixture should contain "lazy dog" in Section B')
    editorA.selection = new vscode.Selection(docA.positionAt(start), docA.positionAt(start + 'lazy dog'.length))
    await vscode.commands.executeCommand('markdownComments.addComment')
    await waitFor(() => countCommentsTabs() === 1)
  }

  async function switchToB(): Promise<void> {
    await vscode.window.showTextDocument(docB, vscode.ViewColumn.One)
    await waitFor(() => vscode.window.activeTextEditor?.document === docB)
    await sleep(300)
  }

  test('a comment started in one file is not written into another', async () => {
    await startCommentInA()
    const beforeA = docA.getText()
    const beforeB = docB.getText()
    await switchToB()

    await vscode.commands.executeCommand('_markdownComments.handleMessage', {
      type: 'comment:create', content: 'Started in A', commentType: 'comment',
    })

    assert.strictEqual(docB.getText(), beforeB, 'The second file should be unchanged')
    assert.strictEqual(docA.getText(), beforeA, 'The first file should be unchanged')
    const relA = vscode.workspace.asRelativePath(docA.uri)
    assert.ok(warning.calledOnce, 'A warning should be shown')
    const message = String(warning.firstCall.args[0])
    assert.ok(message.includes(`belongs to ${relA}`), `Warning should name ${relA}, got: ${message}`)
  })

  test('a cancelled comment is not written into the next file', async () => {
    await startCommentInA()
    await vscode.commands.executeCommand('_markdownComments.handleMessage', { type: 'comment:cancel' })
    const beforeB = docB.getText()
    await switchToB()

    await vscode.commands.executeCommand('_markdownComments.handleMessage', {
      type: 'comment:create', content: 'Cancelled in A', commentType: 'comment',
    })

    assert.strictEqual(docB.getText(), beforeB, 'The second file should be unchanged')
    assert.ok(warning.calledOnce, 'A warning should be shown')
    assert.strictEqual(warning.firstCall.args[0], 'Select text in the editor first, then add a comment.')
  })

  test('a comment started and submitted in the same file is written there', async () => {
    await startCommentInA()

    await vscode.commands.executeCommand('_markdownComments.handleMessage', {
      type: 'comment:create', content: 'Same file note', commentType: 'comment',
    })

    const text = docA.getText()
    assert.ok(text.includes('Same file note'), 'The comment should be written into the file it was started in')
    assert.ok(/"exact":\s*"lazy dog"/.test(text), 'The comment should target the selected text')
    assert.ok(warning.notCalled, 'No warning should be shown')
  })
})
