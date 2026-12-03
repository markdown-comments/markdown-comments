# Inline Formatting Test Cases

This document contains **bold** text for testing comment targeting.

<!-- comment
{
  "id": "1",
  "target": { "exact": "**bold** text" },
  "content": "Comment on bold text with markdown syntax",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

Here we have some *italic* word in the middle of a sentence.

<!-- comment
{
  "id": "2",
  "target": { "exact": "*italic* word" },
  "content": "Comment on italic text with asterisks",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

This paragraph contains `inline code` that should be targeted properly.

<!-- comment
{
  "id": "3",
  "target": { "exact": "`inline code`" },
  "content": "Comment on code with backticks",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

Check out this [link](https://example.com) in the documentation.

<!-- comment
{
  "id": "4",
  "target": { "exact": "[link](https://example.com)" },
  "content": "Comment on link with full markdown syntax",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

This text has ~~strikethrough~~ formatting applied to it.

<!-- comment
{
  "id": "5",
  "target": { "exact": "~~strikethrough~~" },
  "content": "Comment on strikethrough text",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

Complex formatting with **bold and *italic* nested** text combinations.

<!-- comment
{
  "id": "6",
  "target": { "exact": "**bold and *italic* nested**" },
  "content": "Comment on nested formatting",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

This text starts plain **and goes bold** across formatting boundaries.

<!-- comment
{
  "id": "7",
  "target": { "exact": "starts plain **and goes bold" },
  "content": "Comment spanning formatting boundary",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

Only the **middle** word is formatted in this sentence.

<!-- comment
{
  "id": "8",
  "target": { "exact": "middle" },
  "content": "Comment on text within formatting span",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->