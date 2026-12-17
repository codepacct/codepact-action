# Action inputs and outputs

Configure Codepact in a workflow step using `with:`. All inputs are optional.
Paths are relative to the checked-out workspace (the action's working
directory), unless you supply absolute paths. Quote YAML boolean values when
you want to make their string representation explicit.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | No failing findings, or report-only/baseline-writing mode. |
| `1` | At least one remaining error, or a remaining warning with `strict: true`, when failing on findings is enabled. |
| `2` | Execution or input error, including unreadable files, invalid JSON, invalid booleans, or incompatible inputs. |

A baseline removes accepted findings before the error and warning counts are
evaluated. An unresolved discriminant emits a warning annotation but is not
itself counted as a finding. Neither report-only mode nor writing a baseline
suppresses execution errors.

## Inputs

The boolean inputs accept `true`, `1`, `yes`, `false`, `0`, or `no`
(case-insensitive); an empty value uses the default.

| Input | Type | Default | Example | Failure or exit behavior |
| --- | --- | --- | --- | --- |
| `paths` | Whitespace-separated paths/globs | `.` | `contracts/*/src` | Missing paths, unmatched globs or unreadable sources: 2. Findings in selected files may cause 1. |
| `config` | JSON file path | Empty | `codepact.config.json` | Unreadable or malformed JSON: 2. Rules and ranges affect findings and therefore possible exit 1. |
| `baseline` | JSON file path | Empty | `codepact.baseline.json` | Invalid/unreadable baseline, duplicate or unknown rule identity, or combination with `write-baseline`: 2. Only remaining findings can cause 1. |
| `write-baseline` | New JSON file path | Empty | `codepact.baseline.json` | Records current findings and returns 0 on success; existing file, failed write or combination with `baseline`: 2. |
| `strict` | Boolean | `false` | `'true'` | Remaining warnings can cause 1 alongside errors; invalid boolean: 2. |
| `annotate` | Boolean | `true` | `'false'` | Disabling finding annotations does not change exit 0/1; invalid boolean: 2. |
| `summary` | Boolean | `true` | `'false'` | Does not change finding-based exit 0/1; invalid boolean or summary write error: 2. |
| `markdown-out` | Markdown file path | Empty | `docs/ERROR_CODES.md` | Failed file write: 2. Does not change finding-based exit 0/1. |
| `fail-on-findings` | Boolean | `true` | `'false'` | With false, findings do not cause exit 1; execution errors and invalid booleans still cause 2. |

### Selecting sources

`paths` accepts space- or newline-separated entries. Use `*` and `?` within
one path component and `**` for zero or more directories. Each literal path
must exist and each glob must match. Overlapping matches are scanned only once.
Recursive scans skip `.git`, `node_modules`, `target`, `dist` and `build`.
Nested symlinks and wildcard-matched symlinks are not followed; explicitly
supplied symlinks are supported.

```yaml
- uses: codepacct/codepact-action@v1
  with:
    paths: |
      contracts/*/src
      shared/errors.rs
    config: codepact.config.json
    strict: 'true'
```

For example, a configuration file can reserve code ranges:

```json
{
  "ranges": {
    "TokenError": [100, 199],
    "RouterError": [200, 299]
  }
}
```

### Existing findings

Generate an accepted-findings baseline in a deliberate, separate run:

```yaml
- uses: codepacct/codepact-action@v1
  with:
    paths: contracts/
    write-baseline: codepact.baseline.json
```

The file must not already exist. Commit the generated baseline after review,
then use it instead of `write-baseline`:

```yaml
- uses: codepacct/codepact-action@v1
  with:
    paths: contracts/
    baseline: codepact.baseline.json
    strict: 'true'
```

Accepted findings are matched by stable identity rather than line number.
Stale identities are reported and counted separately.

### Report without failing on findings

```yaml
- uses: codepacct/codepact-action@v1
  id: codepact
  with:
    paths: contracts/
    annotate: 'false'
    summary: 'true'
    markdown-out: docs/ERROR_CODES.md
    fail-on-findings: 'false'
```

Create the parent directory for an output file before running the action.
The Markdown report is independent of the step summary. Turning off finding
annotations does not suppress execution errors or other diagnostic warnings.

## Outputs

GitHub exposes action output values as strings. These values are written after
the analysis and report generation succeed, even if findings cause exit 1.
Do not rely on them after exit 2.

| Output | Type | Meaning |
| --- | --- | --- |
| `errors` | Nonnegative integer string | Error-severity findings not accepted by a baseline. |
| `warnings` | Nonnegative integer string | Warning-severity findings not accepted by a baseline. |
| `enums` | Nonnegative integer string | Number of detected `#[contracterror]` enums. |
| `baseline-accepted` | Nonnegative integer string | Findings matched by the baseline, or zero when not reading one. |
| `baseline-stale` | Nonnegative integer string | Baseline entries no longer matching a finding, or zero when not reading one. |

For example, use the step identifier above to consume the error count:

```yaml
- run: echo "Codepact errors: ${{ steps.codepact.outputs.errors }}"
```

See the [README](../README.md) for the rule list and adoption walkthrough.
