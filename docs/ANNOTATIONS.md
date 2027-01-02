# GitHub annotations

When `annotate` is enabled, Codepact writes one workflow command per finding
to standard output. GitHub uses the file and line to place the annotation
on the diff. [`toAnnotation`](../src/annotate.js) selects `error` for a
finding with severity `error` and `warning` for any other severity.

```text
::error file=<path>,line=<line>,title=Codepact%3A <rule>::<message>
::warning file=<path>,line=<line>,title=Codepact%3A <rule>::<message>
```

## Escaping

Escape each property value (`file`, `line`, and `title`) before joining the
properties with commas. Escape the message separately. The final `::`
separates the properties from the message.

| Character | Property value | Message |
| --- | --- | --- |
| Percent sign (`%`) | `%25` | `%25` |
| Carriage return (`\r`) | `%0D` | `%0D` |
| Line feed (`\n`) | `%0A` | `%0A` |
| Colon (`:`) | `%3A` | unchanged |
| Comma (`,`) | `%2C` | unchanged |

Escape percent signs first. Otherwise the percent sign introduced by
encoding a newline, for example, would turn `%0A` into `%250A`.

## Examples

For a collision in `contracts/router,v2/src/error.rs` on line 17, the
comma in the path becomes `%2C`. The colon and comma in the message stay
literal.

```text
::error file=contracts/router%2Cv2/src/error.rs,line=17,title=Codepact%3A code-collision::Code 300: used by RouterError, FactoryError.
```

For a warning with the two-line message below, encode the line break so
the entire command stays on one output line.

```text
Missing explicit error code.
Assign a value to Pending.
```

```text
::warning file=error.rs,line=4,title=Codepact%3A implicit-discriminant::Missing explicit error code.%0AAssign a value to Pending.
```
