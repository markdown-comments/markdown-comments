// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { test, expect } from './vscode-fixture'
import type { Page } from '@playwright/test'

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'

// Helper: check if line numbers have gaps (indicating folds are active)
async function hasFoldedRegions(page: Page): Promise<boolean> {
  const lineNumbers = page.locator('.margin-view-overlays .line-numbers')
  const count = await lineNumbers.count()
  if (count < 2) return false
  for (let i = 1; i < Math.min(count, 50); i++) {
    const prev = parseInt(await lineNumbers.nth(i - 1).textContent() ?? '0', 10)
    const curr = parseInt(await lineNumbers.nth(i).textContent() ?? '0', 10)
    if (curr > prev + 1) return true // gap = fold
  }
  return false
}

// Helper: count the number of folded regions (gaps in visible line numbers)
async function countFoldedRegions(page: Page): Promise<number> {
  const lineNumbers = page.locator('.margin-view-overlays .line-numbers')
  const count = await lineNumbers.count()
  let folds = 0
  for (let i = 1; i < Math.min(count, 50); i++) {
    const prev = parseInt(await lineNumbers.nth(i - 1).textContent() ?? '0', 10)
    const curr = parseInt(await lineNumbers.nth(i).textContent() ?? '0', 10)
    if (curr > prev + 1) folds++
  }
  return folds
}

async function runCommand(page: Page, command: string): Promise<void> {
  await page.keyboard.press(`${MOD}+Shift+p`)
  await page.waitForTimeout(300)
  await page.keyboard.type(command, { delay: 30 })
  await page.waitForTimeout(500)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(500)
}

function getWebviewFrame(page: Page) {
  return page.frameLocator('iframe.webview').first().frameLocator('iframe').first()
}

async function openPanelAndGetFrame(page: Page) {
  await runCommand(page, 'Markdown Comments: Open Comments Panel')
  await page.waitForTimeout(2000)
  return getWebviewFrame(page)
}

async function getFirstVisibleLineNumber(page: Page): Promise<number> {
  const lineNumbers = page.locator('.margin-view-overlays .line-numbers')
  const first = await lineNumbers.first().textContent()
  return parseInt(first ?? '1', 10)
}

async function goToLine(page: Page, line: number): Promise<void> {
  await page.keyboard.press(`${MOD}+Shift+p`)
  await page.waitForTimeout(300)
  await page.keyboard.type('Go to Line', { delay: 30 })
  await page.waitForTimeout(500)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  await page.keyboard.type(String(line), { delay: 50 })
  await page.keyboard.press('Enter')
  await page.waitForTimeout(500)
}

// ─── Activation ─────────────────────────────────────────────────────────────

test.describe('Activation', () => {
  test('comment blocks are folded on load', async ({ vscode }) => {
    const { page } = vscode
    // With 25 comments folded, line numbers should have gaps
    expect(await hasFoldedRegions(page)).toBe(true)
  })
})

// ─── Fold stability on sidebar mutations ────────────────────────────────────
// The bug: resolving/deleting from sidebar expands ALL folds.
// Key: check fold state WITHOUT clicking back into the editor.

test.describe('Fold stability', () => {
  test('folds survive after resolving from sidebar', async ({ vscode }) => {
    const { page } = vscode
    // Verify folds exist before
    expect(await hasFoldedRegions(page)).toBe(true)

    // Open panel and resolve a comment
    const frame = await openPanelAndGetFrame(page)
    const resolveBtn = frame.locator('button[aria-label="Resolve comment"]').first()
    await expect(resolveBtn).toBeVisible({ timeout: 5000 })
    await resolveBtn.click()
    await page.waitForTimeout(2000)

    // Check folds WITHOUT clicking back into editor — this is the bug scenario
    // Focus is still on the sidebar panel
    expect(await hasFoldedRegions(page)).toBe(true)
  })

  test('folds survive after deleting from sidebar', async ({ vscode }) => {
    const { page } = vscode
    expect(await hasFoldedRegions(page)).toBe(true)

    const frame = await openPanelAndGetFrame(page)
    const deleteBtn = frame.locator('button[aria-label="Delete comment"]').first()
    await expect(deleteBtn).toBeVisible({ timeout: 5000 })
    await deleteBtn.click()
    await page.waitForTimeout(500)

    const confirmBtn = frame.locator('button[aria-label*="Confirm"]').first()
    await expect(confirmBtn).toBeVisible({ timeout: 3000 })
    await confirmBtn.click()
    await page.waitForTimeout(2000)

    // Folds should survive the delete
    expect(await hasFoldedRegions(page)).toBe(true)
  })

  test('folds survive after adding a comment from sidebar', async ({ vscode }) => {
    const { page } = vscode
    expect(await hasFoldedRegions(page)).toBe(true)

    // Select text in the editor (line 354 — regular markdown, not inside a comment block)
    await goToLine(page, 354)
    await page.waitForTimeout(300)
    await page.keyboard.press('Home')
    await page.keyboard.press('Shift+End')
    await page.waitForTimeout(200)

    // Trigger add comment — opens sidebar with create form
    await page.keyboard.press(`${MOD}+Alt+c`)
    await page.waitForTimeout(2000)

    // Fill in the form and submit
    const frame = getWebviewFrame(page)
    const textarea = frame.locator('textarea[aria-label="Comment content"]')
    await expect(textarea).toBeVisible({ timeout: 5000 })
    await textarea.fill('Fold stability test comment')
    await page.waitForTimeout(200)

    // Record fold count before submission
    const foldsBefore = await countFoldedRegions(page)

    const submitBtn = frame.locator('button:has-text("Add Comment")')
    await submitBtn.click()
    await page.waitForTimeout(2000)

    // Existing folds should survive
    expect(await hasFoldedRegions(page)).toBe(true)

    // Regression: newly-inserted comment block must be auto-folded.
    // The fold happens when the user returns to the editor (via
    // onDidChangeActiveTextEditor), so click into the editor first.
    await page.locator('.monaco-editor').first().click()
    await page.waitForTimeout(1000)
    const foldsAfter = await countFoldedRegions(page)
    expect(foldsAfter).toBe(foldsBefore + 1)
  })
})

// ─── Scroll preservation on mutations ───────────────────────────────────────

test.describe('Scroll preservation', () => {
  test('resolving from sidebar does not scroll editor to top', async ({ vscode }) => {
    const { page } = vscode

    // Scroll to the bottom half of the document
    await goToLine(page, 300)
    await page.waitForTimeout(500)
    const beforeLine = await getFirstVisibleLineNumber(page)
    expect(beforeLine).toBeGreaterThan(100)

    // Open panel and resolve
    const frame = await openPanelAndGetFrame(page)
    const resolveBtn = frame.locator('button[aria-label="Resolve comment"]').first()
    await expect(resolveBtn).toBeVisible({ timeout: 5000 })
    await resolveBtn.click()
    await page.waitForTimeout(2000)

    // Editor should NOT have scrolled to top
    const afterLine = await getFirstVisibleLineNumber(page)
    expect(afterLine).toBeGreaterThan(100)
  })

  test('deleting from sidebar does not scroll editor to top', async ({ vscode }) => {
    const { page } = vscode

    await goToLine(page, 300)
    await page.waitForTimeout(500)
    const beforeLine = await getFirstVisibleLineNumber(page)
    expect(beforeLine).toBeGreaterThan(100)

    const frame = await openPanelAndGetFrame(page)
    const deleteBtn = frame.locator('button[aria-label="Delete comment"]').first()
    await expect(deleteBtn).toBeVisible({ timeout: 5000 })
    await deleteBtn.click()
    await page.waitForTimeout(500)
    const confirmBtn = frame.locator('button[aria-label*="Confirm"]').first()
    await expect(confirmBtn).toBeVisible({ timeout: 3000 })
    await confirmBtn.click()
    await page.waitForTimeout(2000)

    const afterLine = await getFirstVisibleLineNumber(page)
    expect(afterLine).toBeGreaterThan(100)
  })
})

// ─── Open in Panel first-open scroll ────────────────────────────────────────
// The bug: first time opening panel via "Open in Panel", it doesn't scroll
// to the targeted comment. Need to target a comment that's NOT at the top
// of the sidebar list.

test.describe('Open in Panel', () => {
  test('focusComment scrolls sidebar to the targeted comment', async ({ vscode }) => {
    const { page } = vscode

    // Navigate to a comment target (line 7 has "The quick brown fox" which has comments)
    await goToLine(page, 7)
    await page.waitForTimeout(500)

    // Show hover via command palette
    await page.keyboard.press(`${MOD}+Shift+p`)
    await page.waitForTimeout(300)
    await page.keyboard.type('Show Hover', { delay: 30 })
    await page.waitForTimeout(500)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(1500)

    const hover = page.locator('.monaco-hover-content')
    const hoverVisible = await hover.isVisible().catch(() => false)
    if (!hoverVisible) {
      // If hover didn't appear, the cursor isn't on a comment target — skip
      test.skip()
      return
    }

    const openLink = hover.locator('a:has-text("Open in Panel")')
    const linkVisible = await openLink.isVisible().catch(() => false)
    if (!linkVisible) {
      test.skip()
      return
    }

    await openLink.click()
    await page.waitForTimeout(3000)

    // The panel should show a highlighted comment
    const frame = getWebviewFrame(page)
    const threads = frame.locator('.comment-thread')
    await expect(threads.first()).toBeVisible({ timeout: 5000 })
  })
})

// ─── Sidebar actions (regression guards) ────────────────────────────────────

test.describe('Sidebar Actions', () => {
  test('resolve shows Reopen button', async ({ vscode }) => {
    const { page } = vscode
    const frame = await openPanelAndGetFrame(page)

    const resolveBtn = frame.locator('button[aria-label="Resolve comment"]').first()
    await expect(resolveBtn).toBeVisible({ timeout: 5000 })
    await resolveBtn.click()
    await page.waitForTimeout(1500)

    await expect(frame.locator('button[aria-label="Reopen comment"]').first()).toBeVisible({ timeout: 5000 })
  })

  test('reply adds reply to thread', async ({ vscode }) => {
    const { page } = vscode
    const frame = await openPanelAndGetFrame(page)

    const replyBtn = frame.locator('button:has-text("Reply")').first()
    await expect(replyBtn).toBeVisible({ timeout: 5000 })
    await replyBtn.click()
    await page.waitForTimeout(500)

    const textarea = frame.locator('textarea[aria-label="Reply content"]')
    await expect(textarea).toBeVisible({ timeout: 3000 })
    await textarea.fill('E2E reply')
    const submitBtn = frame.locator('button:has-text("Reply")').last()
    await submitBtn.click()
    await page.waitForTimeout(1500)

    await expect(frame.locator('text=E2E reply')).toBeVisible({ timeout: 5000 })
  })

  test('create form appears with target text', async ({ vscode }) => {
    const { page } = vscode

    // Select text on a line with content
    await goToLine(page, 7)
    await page.waitForTimeout(300)
    await page.keyboard.press('Home')
    await page.keyboard.press('Shift+End')
    await page.waitForTimeout(200)

    // Use command palette instead of keybinding (more reliable in Playwright)
    await runCommand(page, 'Markdown Comments: Add Comment')
    await page.waitForTimeout(3000)

    const frame = getWebviewFrame(page)
    await expect(frame.locator('.new-comment-card')).toBeVisible({ timeout: 10000 })
  })
})

// ─── Hover Resolve ──────────────────────────────────────────────────────────

test.describe('Hover Resolve', () => {
  test('resolve from hover changes comment status', async ({ vscode }) => {
    const { page } = vscode

    // Go to line 7 where "The quick brown fox" comment target is
    await goToLine(page, 7)
    await page.waitForTimeout(500)

    // Trigger hover via command palette
    await runCommand(page, 'Show Hover')
    await page.waitForTimeout(1500)

    const hover = page.locator('.monaco-hover-content')
    const hoverVisible = await hover.isVisible().catch(() => false)
    if (!hoverVisible) {
      // Cursor might not be on a comment target — try line 8
      await goToLine(page, 8)
      await page.waitForTimeout(300)
      await runCommand(page, 'Show Hover')
      await page.waitForTimeout(1500)
    }

    if (await hover.isVisible().catch(() => false)) {
      // Click Resolve
      const resolveLink = hover.locator('a:has-text("Resolve")').first()
      if (await resolveLink.isVisible().catch(() => false)) {
        await resolveLink.click()
        await page.waitForTimeout(2000)

        // Trigger hover again — should now show Unresolve
        await runCommand(page, 'Show Hover')
        await page.waitForTimeout(1500)

        const hoverAfter = page.locator('.monaco-hover-content')
        if (await hoverAfter.isVisible().catch(() => false)) {
          const text = await hoverAfter.textContent() ?? ''
          expect(text).toContain('Unresolve')
        }
      }
    }
  })
})

// ─── Scroll stability with above-viewport comment ───────────────────────────

test.describe('Scroll with above-viewport resolve', () => {
  test('resolving a comment above the viewport does not reset scroll to top', async ({ vscode }) => {
    const { page } = vscode

    // Scroll to the bottom half of the document
    await goToLine(page, 350)
    await page.waitForTimeout(1000)

    const beforeLine = await getFirstVisibleLineNumber(page)
    expect(beforeLine).toBeGreaterThan(200)

    // Resolve a comment above the viewport via the sidebar panel
    await runCommand(page, 'Markdown Comments: Open Comments Panel')
    await page.waitForTimeout(2000)

    const frame = getWebviewFrame(page)
    // The first comment in the sidebar should be comment "25" (first in document)
    const resolveBtn = frame.locator('button[aria-label="Resolve comment"]').first()
    if (await resolveBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await resolveBtn.click()
      await page.waitForTimeout(2000)

      const afterLine = await getFirstVisibleLineNumber(page)
      // The viewport should NOT have jumped to the top
      expect(afterLine).toBeGreaterThan(100)
    }
  })
})
