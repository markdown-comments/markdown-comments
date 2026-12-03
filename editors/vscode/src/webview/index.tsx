// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { createRoot } from 'react-dom/client'
import { CommentPanel } from './CommentPanel'
import { STYLES } from './styles'

declare function acquireVsCodeApi(): {
  postMessage(msg: unknown): void
  getState(): unknown
  setState(state: unknown): void
}

const vscode = acquireVsCodeApi()

// Inject styles — CSP nonce-gates the style tag
const nonce = document.getElementById('root')?.getAttribute('data-nonce') ?? ''
const style = document.createElement('style')
style.setAttribute('nonce', nonce)
style.textContent = STYLES
document.head.appendChild(style)

const el = document.getElementById('root')
if (el) createRoot(el).render(<CommentPanel vscode={vscode} />)
