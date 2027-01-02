# Action inputs and outputs

Set inputs under `with:` in the workflow. GitHub passes each value to the
action as text; boolean inputs accept `true`/`false`, `yes`/`no`, and `1`/`0`
(case-insensitive).

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | The scan completed without failing findings, or findings were configured not to fail the run. |
| `1` | Findings include an error, or include a warning while `strict: true`; this applies only when `fail-on-findings: true` and `write-baseline` is unset. |
| `2` | The action could not complete because an input, path, config, baseline, or file operation was invalid or failed. Setting `fail-on-findings: false` does not suppress execution errors. |

## Inputs

| Input | Type | Default | Example | Exit code it can cause |
| --- | --- | --- | --- | --- |
| `paths` | Path list / glob string | `.` | `paths: contracts/**/*.rs` | `2` for an unreadable path or unmatched glob; `1` if findings fail the configured policy. |
| `config` | File path string | `''` (empty) | `config: codepact.config.json` | `2` if the file cannot be read or parsed as JSON; `1` if its rules produce failing findings. |
| `baseline` | File path string | `''` (empty) | `baseline: codepact.baseline.json` | `2` if missing, malformed, invalid, or combined with `write-baseline`; `1` if unsuppressed findings fail the configured policy. |
| `write-baseline` | File path string | `''` (empty) | `write-baseline: codepact.baseline.json` | `2` if the file cannot be created or the input conflicts with `baseline`. Findings do not cause `1` while writing a baseline. |
| `strict` | Boolean | `false` | `strict: true` | `1` for warning findings when the shared exit-code conditions above apply; `2` for an invalid boolean value. |
| `annotate` | Boolean | `true` | `annotate: false` | No findings-related exit code; `2` for an invalid boolean value. |
| `summary` | Boolean | `true` | `summary: false` | No findings-related exit code; `2` for an invalid boolean value or a failed job-summary write. |
| `markdown-out` | File path string | `''` (empty) | `markdown-out: docs/ERROR_CODES.md` | `2` if the Markdown file cannot be written; it does not change the findings exit code. |
| `fail-on-findings` | Boolean | `true` | `fail-on-findings: false` | `1` for error findings, or strict-mode warnings, when enabled and `write-baseline` is unset; `2` for an invalid boolean value. |

`paths` accepts paths separated by spaces or newlines. Globs support `*` and
`?` within a path component and `**` for zero or more directories. Each glob
must match a path. Recursive scans skip `.git`, `node_modules`, `target`,
`dist`, and `build`.

`config` must contain valid JSON with optional `ranges` and `ignore` settings.
`baseline` and `write-baseline` cannot be used together. A baseline records
accepted findings; writing one creates a new file and refuses to overwrite an
existing file.

## Outputs

Outputs are provided by GitHub as strings.

| Output | Description | Example |
| --- | --- | --- |
| `version` | Vendored `codepact-core` commit identifier. | `0123456789abcdef...` |
| `errors` | Number of error-severity findings not accepted by the baseline. | `0` |
| `warnings` | Number of warning-severity findings not accepted by the baseline. | `1` |
| `enums` | Number of discovered `#[contracterror]` enums. | `3` |
| `baseline-accepted` | Number of findings accepted by the baseline. | `2` |
| `baseline-stale` | Number of baseline entries that no longer match a finding. | `0` |
