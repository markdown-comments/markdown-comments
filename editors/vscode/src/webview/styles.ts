// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// CSS string injected at runtime via <style> tag.
// Single source of truth for webview styles.
export const STYLES = `
.comment-panel {
  padding: 10px;
  color: var(--vscode-foreground);
  font-family: var(--vscode-font-family);
  font-size: 13px;
}
.comment-panel h3 { margin-top: 0; }
.empty-state {
  color: var(--vscode-descriptionForeground);
  text-align: center;
  padding: 24px 12px;
}
.select-hint {
  color: var(--vscode-descriptionForeground);
  font-size: 12px;
  padding: 8px 0;
}
.new-comment-card {
  border: 1px solid var(--vscode-focusBorder);
  border-radius: 4px;
  padding: 10px 12px;
  margin-bottom: 12px;
  background: var(--vscode-editor-background);
}
.new-comment-heading {
  margin: 0 0 6px;
  font-size: 13px;
  color: var(--vscode-foreground);
}
.select-hint kbd {
  background: var(--vscode-keybindingLabel-background, rgba(128,128,128,0.17));
  border: 1px solid var(--vscode-keybindingLabel-border, rgba(128,128,128,0.33));
  border-radius: 3px;
  padding: 1px 4px;
  font-size: 11px;
}
.section-heading {
  color: var(--vscode-descriptionForeground);
  margin-top: 16px;
  font-size: 13px;
  font-weight: 600;
}
.comment-thread {
  padding: 8px 12px;
  margin-bottom: 12px;
  background-color: var(--vscode-editor-background);
  border-radius: 0 4px 4px 0;
}
.comment-thread:hover { background-color: var(--vscode-list-hoverBackground); }
.comment-thread.resolved { color: var(--vscode-disabledForeground); }
.comment-thread.highlight { animation: flash 3s ease-out; }
@keyframes flash {
  0%, 20% { background-color: var(--vscode-editor-findMatchHighlightBackground, rgba(255, 200, 50, 0.3)); }
  100% { background-color: var(--vscode-editor-background); }
}
.thread-header { display: flex; align-items: center; gap: 6px; margin-bottom: 4px; }
.thread-type { font-weight: bold; text-transform: capitalize; }
.thread-resolved-badge { font-size: 11px; color: var(--vscode-descriptionForeground); font-style: italic; }
.thread-meta { font-size: 11px; color: var(--vscode-descriptionForeground); margin-bottom: 6px; }
.thread-target { font-size: 12px; color: var(--vscode-descriptionForeground); margin-bottom: 6px; font-style: italic; }
.thread-content { white-space: pre-wrap; margin-bottom: 4px; }
.thread-reasoning { font-size: 12px; color: var(--vscode-descriptionForeground); margin-top: 4px; }
.thread-replies-heading { font-size: 11px; font-weight: bold; color: var(--vscode-descriptionForeground); margin: 10px 0 6px; }
.reply { margin-bottom: 8px; margin-left: 12px; padding: 4px 0 4px 10px; }
.reply-meta { font-size: 11px; color: var(--vscode-descriptionForeground); margin-bottom: 2px; }
.reply-content { white-space: pre-wrap; }
.comment-actions { display: flex; gap: 4px; margin-top: 8px; flex-wrap: wrap; }
.action-btn {
  background: none;
  border: 1px solid transparent;
  border-color: var(--vscode-contrastBorder, transparent);
  color: var(--vscode-descriptionForeground);
  font-size: 11px;
  padding: 2px 6px;
  cursor: pointer;
  border-radius: 3px;
}
.action-btn:hover { color: var(--vscode-foreground); border-color: var(--vscode-input-border); }
.action-btn.destructive:hover { color: var(--vscode-errorForeground, #f44); }
.navigate-btn { margin-left: auto; }
.confirm-bar { display: flex; align-items: center; gap: 6px; font-size: 11px; margin-top: 4px; color: var(--vscode-errorForeground, #f44); }
.confirm-bar button {
  font-size: 11px; padding: 1px 8px; cursor: pointer; border-radius: 3px;
  border: 1px solid var(--vscode-input-border);
  background: var(--vscode-input-background);
  color: var(--vscode-input-foreground);
}
.confirm-yes {
  background: var(--vscode-inputValidation-errorBackground, #5a1d1d);
  color: var(--vscode-inputValidation-errorForeground, #f88);
  border: 1px solid var(--vscode-inputValidation-errorBorder, #be1100);
}
.comment-form { margin: 8px 0 12px; display: flex; flex-direction: column; gap: 6px; }
.comment-form textarea, .comment-form select {
  background: var(--vscode-input-background);
  color: var(--vscode-input-foreground);
  border: 1px solid var(--vscode-input-border);
  border-radius: 3px;
  padding: 6px 8px;
  font-family: var(--vscode-font-family);
  font-size: 12px;
  resize: vertical;
}
.comment-form textarea:focus, .comment-form select:focus { outline: none; border-color: var(--vscode-focusBorder); }
.comment-form textarea { min-height: 60px; }
.form-row { display: flex; gap: 6px; align-items: center; }
.submit-btn {
  background: var(--vscode-button-background);
  color: var(--vscode-button-foreground);
  border: 1px solid var(--vscode-contrastBorder, transparent);
  border-radius: 3px; padding: 4px 12px; font-size: 12px; cursor: pointer;
}
.submit-btn:hover { background: var(--vscode-button-hoverBackground); }
.submit-btn:disabled { opacity: 0.5; cursor: default; }
.cancel-btn {
  background: none;
  border: 1px solid var(--vscode-input-border);
  color: var(--vscode-foreground);
  border-radius: 3px; padding: 4px 12px; font-size: 12px; cursor: pointer;
}
.cancel-btn:hover { background: var(--vscode-toolbar-hoverBackground); }
.action-btn:focus-visible,
.submit-btn:focus-visible,
.cancel-btn:focus-visible,
.confirm-bar button:focus-visible {
  outline: 2px solid var(--vscode-focusBorder);
  outline-offset: 1px;
}
.unanchored-banner { margin-top: 16px; padding: 8px 12px; border: 1px dashed var(--vscode-input-border); border-radius: 4px; }
.unanchored-banner h4 { margin: 0 0 4px; color: var(--vscode-descriptionForeground); font-size: 13px; }
.unanchored-explanation { font-size: 11px; color: var(--vscode-descriptionForeground); margin-bottom: 8px; }
.error-fallback { padding: 20px; text-align: center; color: var(--vscode-errorForeground, #f44); }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); border: 0; }
`
