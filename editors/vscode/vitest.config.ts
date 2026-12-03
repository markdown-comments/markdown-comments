// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    exclude: [
      ...configDefaults.exclude,
      "**/build/**",
      "**/dist/**",
      "**/out/**",
      // src/test holds the VS Code integration and Playwright end-to-end suites, which
      // need a real editor host and so are run by their own commands rather than here.
      "**/src/test/**",
    ],
    silent: "passed-only",
    coverage: {
      include: ["src/**/*.ts"],
      reporter: ["text-summary", "html"],
      reportsDirectory: "coverage",
    },
  },
});
