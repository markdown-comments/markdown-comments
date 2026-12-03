# Contributing to Markdown Comments

Thank you for your interest in contributing. This document covers how to propose a change, what the repository expects of a change, and how to report a security issue.

## Reporting security issues

Please do not open a public issue for a suspected security problem, because doing so discloses it before there is a fix.

Report it instead through the [AWS Vulnerability Disclosure Program on HackerOne](https://hackerone.com/aws_vdp), or by email to [aws-security@amazon.com](mailto:aws-security@amazon.com). The [vulnerability reporting page](https://aws.amazon.com/security/vulnerability-reporting/) describes the process in more detail. Reports are handled under coordinated disclosure, so we will work with you on the timing of any public description.

## Reporting bugs and requesting features

Open an issue and search the existing issues first, since someone may already have raised it. A useful bug report says what you expected, what happened instead, and gives the smallest Markdown document that reproduces the problem. Because this project is a document format, a failing input is usually far more useful than a description of one.

## Proposing a change

Fork the repository, create a branch, make your change, and open a pull request against `main`. Keep a pull request focused on one thing, since a small reviewable change is merged much faster than a large mixed one.

Before opening a pull request, please make sure that the build passes, that the tests pass, and that any new behaviour is covered by a test.

```bash
pnpm install
pnpm build
pnpm test
```

If you change the Obsidian plugin, also follow [`editors/obsidian/TESTING.md`](editors/obsidian/TESTING.md), because its in-app check, `pnpm e2e` run from `editors/obsidian`, launches the Obsidian desktop app and is not part of `pnpm test`.

Each of the Obsidian and Typora plugins needs a version that neither plugin has been released under, because both are released under bare `x.y.z` tags and so share one tag namespace. `pnpm check:versions`, which `pnpm test` runs first, compares only the two current versions. It does not check older tags, so a release must not reuse a tag that either plugin has been released under.

## Changes to the specification

The specification in `spec/` is the primary artifact of this project and every implementation depends on it, so changes there are held to a higher bar than changes to any single implementation.

A change to the format needs a matching change to the conformance corpus in `spec/conformance/`, because the corpus is what every implementation validates against and an untested rule is not really part of the format. Add a fixture and its expected output together, and explain in the pull request why existing documents remain valid, or if they do not, say exactly what breaks.

Please open an issue to discuss a format change before writing it. A rule that is easy to add is often hard to remove, since removing it breaks documents that people have already written.

## Implementing the format elsewhere

Implementations in other languages are welcome, whether they live in this repository or in your own. Validate against the corpus in `spec/conformance/` rather than writing your own fixtures, so that all implementations agree on the same edge cases. If your implementation deliberately does not support part of the format, record that as a known gap rather than adjusting the shared fixtures to match.

## Code review

A maintainer will review your pull request. Reviews are done in good faith and questions in a review are usually requests to understand the change rather than objections to it.

## Contributor agreement

The pull request template carries a line confirming that this project may use, modify, copy, and redistribute your contribution. Submitting the pull request is what records your agreement, so there is no separate form to sign and nothing to repeat on later contributions.

## Licensing

This project is released under the Apache License 2.0, and contributions are accepted under the same license. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

### File headers

Source files carry a two-line header, and a new source file should carry one too:

```ts
// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0
```

Use the comment syntax of the language, so `#` in Python and shell rather than `//`. In a file with a shebang the header goes immediately below it, because the shebang has to stay on the first line.

The header applies to source files, meaning TypeScript, Python, and shell. It is deliberately not applied to the specification, the conformance fixtures, or the golden output files, because the golden files record the line numbers that the validator reports, so adding a line to a fixture would shift every one of them.
