# Markdown Comments specification

This directory holds the normative specification for the Markdown Comments format and the conformance corpus that every implementation validates against. It is the primary artifact of this project, and the implementations elsewhere in the repository exist to serve it rather than the other way round.

## Contents

| Path | What it is |
|---|---|
| [`markdown-comments-1.0.md`](markdown-comments-1.0.md) | The normative specification. Section numbers such as `§2.1` referenced by validator output point here. |
| [`design-notes.md`](design-notes.md) | Rationale for the design decisions, including alternatives that were considered and rejected. Not normative. |
| [`conformance/fixtures/`](conformance/fixtures/) | Markdown documents exercising the format, including deliberately malformed ones. |
| [`conformance/expected/`](conformance/expected/) | The output a conforming validator produces for each fixture. |
| [`conformance/run.sh`](conformance/run.sh) | Runs the corpus against a validator and reports which fixtures disagree. |

## Running the corpus

```bash
./conformance/run.sh
```

That runs the reference Python validator. To check a different implementation, pass the command that invokes it, and the runner will append each fixture path in turn:

```bash
./conformance/run.sh node ../path/to/my-validator.js
./conformance/run.sh cargo run --quiet --
```

## How the corpus works

Each fixture in `fixtures/` has a matching golden file in `expected/` holding the exact output a conforming validator produces for it. A fixture and its golden file are added together, because a rule with no fixture is not really part of the format.

The corpus deliberately includes documents that are expected to fail validation, which is why the runner ignores exit status and compares output instead. The `malformed/` fixtures each isolate a single violation, so a failure points at one rule rather than leaving you to guess which of several problems was detected.

Paths recorded in the golden files are relative to `fixtures/`, and the runner invokes the validator from inside that directory to keep it that way. This matters because it makes the corpus relocatable, so it produces the same output regardless of where the repository is checked out or where the corpus is vendored to.

## Implementing the format

Validate against this corpus rather than writing fixtures of your own, so that every implementation agrees on the same edge cases. Two implementations that each pass their own tests can still disagree about a document, and the corpus exists to catch exactly that.

If your implementation deliberately does not support part of the format, record that as a known gap on your side rather than adjusting the shared fixtures to match it. Changing a shared fixture to accommodate one implementation silently changes the format for all of them.

## Changing the format

Changes here affect every implementation, so they are held to a higher bar than changes to any single one. See [CONTRIBUTING.md](../CONTRIBUTING.md) for what a format change needs, and please open an issue to discuss it before writing it, since a rule that is easy to add is hard to remove once documents rely on it.
