# Rendered Block Target Tests

## Mermaid Diagrams

```mermaid
graph TD
    A[Start] --> B{Decision}
    B -->|Yes| C[Do something]
    B -->|No| D[Do nothing]
    C --> E[End]
    D --> E
```

<!-- comment
{
  "id": "1",
  "type": "question",
  "target": {
    "exact": "B \u002d\u002d>|Yes| C[Do something]",
    "prefix": "A[Start] \u002d\u002d> B{Decision}\n    ",
    "suffix": "\n    B \u002d\u002d>|No| D[Do nothing]"
  },
  "content": "Should this branch also log the action?",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "reviewer" }
}
-->

<!-- comment
{
  "id": "2",
  "type": "issue",
  "target": {
    "exact": "D[Do nothing]",
    "prefix": "B \u002d\u002d>|No| ",
    "suffix": "\n    C \u002d\u002d> E[End]"
  },
  "content": "We should handle the no-op case explicitly",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "reviewer" }
}
-->

## Math Blocks

$$
E = mc^2 + \frac{1}{2}mv^2
$$

<!-- comment
{
  "id": "3",
  "type": "comment",
  "target": {
    "exact": "\\frac{1}{2}mv^2",
    "prefix": "E = mc^2 + ",
    "suffix": "\n$$"
  },
  "content": "This is the kinetic energy term",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "reviewer" }
}
-->

## Multiple Comments on One Mermaid Block

```mermaid
sequenceDiagram
    Alice->>Bob: Hello
    Bob->>Alice: Hi back
    Alice->>Bob: How are you?
```

<!-- comment
{
  "id": "4",
  "target": {
    "exact": "Alice->>Bob: Hello",
    "prefix": "sequenceDiagram\n    "
  },
  "content": "First comment on this diagram",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "reviewer" }
}
-->

<!-- comment
{
  "id": "5",
  "target": {
    "exact": "Bob->>Alice: Hi back",
    "prefix": "Alice->>Bob: Hello\n    "
  },
  "content": "Second comment on same diagram",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "reviewer" }
}
-->
