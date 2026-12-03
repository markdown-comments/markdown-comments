// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { test as base, type Page, type ElectronApplication } from '@playwright/test'
import { _electron as electron } from 'playwright'
import * as path from 'path'
import * as fs from 'fs'

const EXTENSION_PATH = path.resolve(__dirname, '../../..')
const FIXTURES_PATH = path.resolve(__dirname, '../../../test/fixtures')
const VSCODE_TEST_DIR = path.resolve(__dirname, '../../../.vscode-test')

// How long to wait for the extension to activate and decorate
const ACTIVATION_WAIT = 5000

function findVSCodeBinary(): string {
  const entries = fs.readdirSync(VSCODE_TEST_DIR).filter(e => e.startsWith('vscode-')).sort()
  if (entries.length === 0) throw new Error(`No VS Code installation found in ${VSCODE_TEST_DIR}`)
  const latest = entries[entries.length - 1]
  const dir = path.join(VSCODE_TEST_DIR, latest)

  // macOS
  const macPath = path.join(dir, 'Visual Studio Code.app/Contents/MacOS/Electron')
  if (fs.existsSync(macPath)) return macPath

  // Linux
  const linuxPath = path.join(dir, 'code')
  if (fs.existsSync(linuxPath)) return linuxPath

  throw new Error(`Cannot find VS Code binary in ${dir}`)
}

export type VSCodeFixture = {
  app: ElectronApplication
  page: Page
  tmpFile: string
}

export const test = base.extend<{ vscode: VSCodeFixture }>({
  vscode: async ({}, use) => {
    const tmpDir = path.join(FIXTURES_PATH, '.tmp')
    if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true })
    const tmpFile = path.join(tmpDir, `e2e-${Date.now()}.md`)
    const sourceFile = fs.existsSync(path.join(FIXTURES_PATH, 'comments-test-large.md'))
      ? path.join(FIXTURES_PATH, 'comments-test-large.md')
      : path.join(FIXTURES_PATH, 'test-comments.md')
    fs.copyFileSync(sourceFile, tmpFile)

    const userDataDir = path.join(tmpDir, `user-data-${Date.now()}`)
    fs.mkdirSync(userDataDir, { recursive: true })

    const app = await electron.launch({
      executablePath: findVSCodeBinary(),
      args: [
        `--extensionDevelopmentPath=${EXTENSION_PATH}`,
        '--disable-extensions',
        '--disable-gpu',
        '--no-sandbox',
        `--user-data-dir=${userDataDir}`,
        tmpFile,
      ],
    })

    const page = await app.firstWindow()
    await page.waitForTimeout(ACTIVATION_WAIT)

    await use({ app, page, tmpFile })

    await app.close()
    try { fs.unlinkSync(tmpFile) } catch {}
    try { fs.rmSync(userDataDir, { recursive: true }) } catch {}
  },
})

export { expect } from '@playwright/test'
