# Markdown Comments test fixture

Covers the cases where a comment's highlight depends on how Obsidian renders the target,
rather than on the comment format itself. Copy into a scratch vault and open in Live Preview.
Section I is the exception, because its comments carry values the format does not list.
Section J holds an archived comment, which must get no highlight and must not open on a click.

Tables B, C, E, H and I are pre-padded in Obsidian's own table style so its table editor will not
reformat them and shift the offsets the anchors depend on. Section D is deliberately unpadded
and has no leading pipes, so do not put the cursor in it before running the checks.

## A. Baseline, inline text

This paragraph contains an anchored phrase for the baseline highlight check, and nothing else of interest.

## B. Body cell and header cell

| Metric               | Owner | Status   |
| -------------------- | ----- | -------- |
| Time to first reply  | Infra | On track |
| Open support tickets | Web   | At risk  |

## C. A second table repeating the same cell text

Table C repeats the header `Owner` and the value `At risk` from table B. Marking by text alone
would tint both, so only the intended cell should light up in each.

| Metric        | Owner | Status  |
| ------------- | ----- | ------- |
| Response time | Data  | At risk |

## D. No leading pipe, and an escaped pipe

Metric | Threshold | Notes
-------|-----------|------
Queue depth | 40 | spillover path
Pipe in cell | a \| b | escaped delimiter

## E. Pipe inside inline code

| Command           | Effect         |
| ----------------- | -------------- |
| `grep x \| wc -l` | counts matches |

## F. Table inside a callout

> [!note] Callout table
> | Region | State         |
> | ------ | ------------- |
> | east   | callout-green |

## G. Table inside a list item

Obsidian does not render an indented table inside a list item as a table at all, so the cell
below stays plain text and the ordinary inline highlight handles it. Kept as a regression guard:
if a future Obsidian starts rendering these, this case becomes a real table-mapping case.

- First step, with a table under it:

  | Step  | Result     |
  | ----- | ---------- |
  | build | list-green |

## H. Alignment markers in the delimiter row

| Left | Center | Right |
| :--- | :----: | ----: |
| aaa  |  bbb   |   ccc |

## I. A type and a status the specification does not list

The specification tells readers to treat an unlisted type as a comment and an unlisted status as
open, so both cases here must render exactly like t1. One is inline text and one is a table cell.

This sentence holds the inline target with a made-up type and status for the defaults check.

| Field  | Value          |
| ------ | -------------- |
| filter | crafted-values |

## J. An archived comment

An archived comment is hidden while Show archived is off, which is the default. Its target below
must get no highlight, and a click on it must open no popover.

This sentence holds the archived target that a click must leave closed.

<!-- comment
{
  "id": "t1",
  "type": "comment",
  "target": { "exact": "anchored phrase for the baseline highlight check" },
  "content": "Baseline. Inline highlight plus a gutter marker on this line.",
  "created": { "timestamp": "2026-01-01T00:00:00Z", "author": "fixture" }
}
-->

<!-- comment
{
  "id": "t2",
  "type": "issue",
  "target": { "exact": "At risk", "prefix": "| Web   | " },
  "content": "Body cell in table B. Tints the Status cell of the Open support tickets row, and only that one.",
  "created": { "timestamp": "2026-01-01T00:00:00Z", "author": "fixture" }
}
-->

<!-- comment
{
  "id": "t3",
  "type": "question",
  "target": { "exact": "Owner", "suffix": " | Status   |" },
  "content": "Header cell in table B. Tints the Owner header in B, not the one in C.",
  "created": { "timestamp": "2026-01-01T00:00:00Z", "author": "fixture" }
}
-->

<!-- comment
{
  "id": "t4",
  "type": "praise",
  "target": { "exact": "At risk", "prefix": "| Data  | " },
  "content": "Same cell text as t2 but in table C. Only this cell should tint.",
  "created": { "timestamp": "2026-01-01T00:00:00Z", "author": "fixture" }
}
-->

<!-- comment
{
  "id": "t5",
  "type": "comment",
  "target": { "exact": "spillover path" },
  "content": "Row has no leading pipe, so the pipe count must not be decremented. Tints Notes, not Threshold.",
  "created": { "timestamp": "2026-01-01T00:00:00Z", "author": "fixture" }
}
-->

<!-- comment
{
  "id": "t6",
  "type": "suggestion",
  "target": { "exact": "escaped delimiter" },
  "content": "Row holds an escaped pipe, which is not a cell boundary. Tints Notes, not one column left.",
  "created": { "timestamp": "2026-01-01T00:00:00Z", "author": "fixture" }
}
-->

<!-- comment
{
  "id": "t7",
  "type": "issue",
  "target": { "exact": "counts matches" },
  "content": "The cell to the left holds an escaped pipe inside inline code. Tints Effect.",
  "created": { "timestamp": "2026-01-01T00:00:00Z", "author": "fixture" }
}
-->

<!-- comment
{
  "id": "t8",
  "type": "comment",
  "target": { "exact": "callout-green" },
  "content": "Table inside a callout. Every row carries a '>' prefix, which has to be stripped before the delimiter row test or the table is skipped and this cell gets no tint.",
  "created": { "timestamp": "2026-01-01T00:00:00Z", "author": "fixture" }
}
-->

<!-- comment
{
  "id": "t9",
  "type": "comment",
  "target": { "exact": "list-green" },
  "content": "Indented table in a list item. Obsidian renders no table here, so this resolves to an inline span.",
  "created": { "timestamp": "2026-01-01T00:00:00Z", "author": "fixture" }
}
-->

<!-- comment
{
  "id": "t10",
  "type": "comment",
  "target": { "exact": "bbb" },
  "content": "Delimiter row carries alignment colons, which must still read as a delimiter row. Tints Center.",
  "created": { "timestamp": "2026-01-01T00:00:00Z", "author": "fixture" }
}
-->

<!-- comment
{
  "id": "t11",
  "type": "issue",
  "target": { "exact": "ccc" },
  "content": "Resolved comment on a table cell. With Show resolved on, the cell tint must match inline resolved text.",
  "status": "resolved",
  "created": { "timestamp": "2026-01-01T00:00:00Z", "author": "fixture" }
}
-->

<!-- comment
{
  "id": "t12",
  "type": "nonsense",
  "target": { "exact": "inline target with a made-up type and status" },
  "content": "Unlisted type and status on inline text. Must carry mc-type-comment and the open tint, like t1.",
  "status": "nonsense",
  "created": { "timestamp": "2026-01-01T00:00:00Z", "author": "fixture" }
}
-->

<!-- comment
{
  "id": "t13",
  "type": "needs review",
  "target": { "exact": "crafted-values" },
  "content": "Type and status with spaces on a table cell. Must carry mc-type-comment and the open tint, like t1.",
  "status": "a b",
  "created": { "timestamp": "2026-01-01T00:00:00Z", "author": "fixture" }
}
-->

<!-- comment
{
  "id": "t14",
  "type": "issue",
  "target": { "exact": "archived target that a click must leave closed" },
  "content": "Archived comment on inline text. Gets no highlight while Show archived is off, and a click on its text opens no popover.",
  "status": "archived",
  "created": { "timestamp": "2026-01-01T00:00:00Z", "author": "fixture" }
}
-->
