// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { App, PluginSettingTab, Setting } from "obsidian";
import type MarkdownCommentsPlugin from "./main";

export interface MCSettings {
  authorName: string;
  showResolved: boolean;
  showArchived: boolean;
  highlightOpacity: number;
  // Whether the one-time "set an author name" prompt has been shown. Paired with an
  // empty authorName so that someone who deliberately wants unattributed comments is
  // asked once and then left alone.
  authorNamePromptSeen: boolean;
}

export const DEFAULT_SETTINGS: MCSettings = {
  authorName: "",
  showResolved: true,
  showArchived: false,
  highlightOpacity: 0.25,
  authorNamePromptSeen: false,
};

export class MCSettingTab extends PluginSettingTab {
  plugin: MarkdownCommentsPlugin;

  constructor(app: App, plugin: MarkdownCommentsPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName("Author name")
      .setDesc("Shown as the author of comments you create.")
      .addText((text) =>
        text.setValue(this.plugin.settings.authorName).onChange(async (v) => {
          this.plugin.settings.authorName = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Show resolved comments")
      .addToggle((t) =>
        t.setValue(this.plugin.settings.showResolved).onChange(async (v) => {
          this.plugin.settings.showResolved = v;
          await this.plugin.saveSettings();
          this.plugin.refreshEditors();
        })
      );

    new Setting(containerEl)
      .setName("Show archived comments")
      .addToggle((t) =>
        t.setValue(this.plugin.settings.showArchived).onChange(async (v) => {
          this.plugin.settings.showArchived = v;
          await this.plugin.saveSettings();
          this.plugin.refreshEditors();
        })
      );

    new Setting(containerEl)
      .setName("Highlight opacity")
      .setDesc("Background highlight opacity (0–1)")
      .addSlider((s) =>
        s
          .setLimits(0, 1, 0.05)
          .setValue(this.plugin.settings.highlightOpacity)
          .setDynamicTooltip()
          .onChange(async (v) => {
            this.plugin.settings.highlightOpacity = v;
            document.documentElement.style.setProperty("--mc-opacity", String(v));
            await this.plugin.saveSettings();
          })
      );
  }
}
