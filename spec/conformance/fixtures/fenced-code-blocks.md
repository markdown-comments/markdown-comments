# Fenced Code Blocks Test

This paragraph tests basic functionality.

```
some code
<!-- comment {"id": "fake1"} -->
more code
```

<!-- comment
{
  "id": "1",
  "target": { "exact": "This paragraph tests basic functionality." },
  "content": "Real comment on the paragraph",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

Here's a markdown example with fake comment syntax.

```markdown
# Example
Some text here.
<!-- comment {"id": "fake2", "broken": true} -->
```

<!-- comment
{
  "id": "2",
  "target": { "exact": "Here's a markdown example with fake comment syntax." },
  "content": "Comment explaining the example",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

Comments use JSON format with required fields. The code block below shows the structure:

```json
{
  "id": "example",
  "target": { "exact": "text" },
  "content": "comment text",
  "created": { "timestamp": "ISO date", "author": "name" }
}
```

<!-- comment
{
  "id": "3",
  "target": { "exact": "Comments use JSON format with required fields." },
  "content": "This explains the comment structure",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

Nested code blocks example:

````
```
<!-- comment {"id": "fake3"} -->
```
````

Code block with immediate comment:
```
fake comment inside
```
<!-- comment
{
  "id": "4",
  "target": { "exact": "Code block with immediate comment:" },
  "content": "Real comment after code block",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->


Tilde fence with fake comment inside:

~~~
<!-- comment {"id": "fake4"} -->
~~~

<!-- comment
{
  "id": "5",
  "target": { "exact": "Tilde fence with fake comment inside:" },
  "content": "Real comment after tilde fence",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

Tilde fence with info string:

~~~python
def example():
    # <!-- comment {"id": "fake5"} -->
    pass
~~~

<!-- comment
{
  "id": "6",
  "target": { "exact": "Tilde fence with info string:" },
  "content": "Real comment after tilde fence with info string",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->
