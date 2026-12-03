# Test Document

This is a paragraph with some text content.

<!-- comment
{
  "id": "1",
  "target": { "exact": "This is a paragraph with some text content." },
  "content": "Comment after paragraph",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

## Heading Text

<!-- comment
{
  "id": "2",
  "target": { "exact": "Heading Text" },
  "content": "Comment after heading",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

- First list item
- Second list item

<!-- comment
{
  "id": "3",
  "target": { "exact": "Second list item" },
  "content": "Comment after unordered list item",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

1. First ordered item
2. Second ordered item

<!-- comment
{
  "id": "4",
  "target": { "exact": "Second ordered item" },
  "content": "Comment after ordered list item",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

> This is a blockquote with important information.

<!-- comment
{
  "id": "5",
  "target": { "exact": "This is a blockquote with important information." },
  "content": "Comment after blockquote",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

```javascript
function example() {
  return "code";
}
```

<!-- comment
{
  "id": "6",
  "target": { "exact": "```javascript" },
  "content": "Comment after code block",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

| Header 1 | Header 2 |
|----------|----------|
| Cell 1   | Cell 2   |

<!-- comment
{
  "id": "7",
  "target": { "exact": "Cell 1" },
  "content": "Comment after table",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

![Alt text for diagram](./images/architecture.png)

<!-- comment
{
  "id": "10",
  "target": { "exact": "Alt text for diagram" },
  "content": "Comment after image",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

```mermaid
graph TD
    A[Start] --> B[Process]
    B --> C[End]
```

<!-- comment
{
  "id": "11",
  "target": { "exact": "```mermaid" },
  "content": "Comment after mermaid diagram",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

This paragraph has multiple comments with different target positions.

<!-- comment
{
  "id": "8",
  "target": { "exact": "This paragraph has" },
  "content": "First comment on paragraph",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

<!-- comment
{
  "id": "9",
  "target": { "exact": "multiple comments" },
  "content": "Second comment on same paragraph",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->