# Code Block Target Tests

Comment targeting a specific line inside a code block:

```python
def hello():
    print("Hello, world!")
    return True
```

<!-- comment
{
  "id": "1",
  "type": "issue",
  "target": {
    "exact": "print(\"Hello, world!\")",
    "prefix": "def hello():\n    ",
    "suffix": "\n    return True"
  },
  "content": "Use logging instead of print",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "reviewer" }
}
-->

Comment targeting a multi-line range inside a code block:

```javascript
function add(a, b) {
  const result = a + b;
  console.log(result);
  return result;
}
```

<!-- comment
{
  "id": "2",
  "type": "suggestion",
  "target": {
    "exact": "const result = a + b;\n  console.log(result);",
    "prefix": "function add(a, b) {\n  ",
    "suffix": "\n  return result;"
  },
  "content": "Remove the intermediate variable and log",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "reviewer" }
}
-->

Comment targeting text that also appears outside the code block:

The function returns True.

```python
def check():
    return True
```

<!-- comment
{
  "id": "3",
  "target": {
    "exact": "return True",
    "prefix": "def check():\n    ",
    "suffix": "\n```"
  },
  "content": "This targets the code, not the prose above",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "reviewer" }
}
-->
