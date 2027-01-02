<p align="center">
  <img src="https://raw.githubusercontent.com/codepacct/codepact-core/main/assets/codepact-banner.svg" alt="Codepact" width="860">
</p>

# Codepact Action

Run the [Codepact](https://github.com/codepacct/codepact-core) error-code
integrity check in your contract repository's CI. Findings are reported as
GitHub annotations so reviewers can find issues in the build. Some collision
annotations currently point to the enum declaration rather than the variant;
see [issue #2](https://github.com/codepacct/codepact-action/issues/2).

No dependencies, no install step, no Rust toolchain required.

## Quick start

```yaml
name: Contract error codes

on: [pull_request]

jobs:
  codepact:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: codepacct/codepact-action@v1
        with:
          paths: contracts/
```

The action fails when it detects a collision. It is a lexical check, not a
security audit: unsupported Rust syntax can result in missed findings.

Pin a commit or a release tag in production. `v1` follows the latest compatible
release; the full commit is visible in the tag.

## Releases

`v1` is a floating tag that always points at the newest compatible release. It
is not moved by hand: publishing a GitHub release runs the `release` workflow
([`.github/workflows/release.yml`](.github/workflows/release.yml)), which

1. checks that `CHANGELOG.md` already has a `## [<version>]` entry for the
   released version and fails the release if it does not, then
2. force-updates `v1` to the released commit using only the `contents: write`
   permission.

To cut a release, add the changelog entry, commit it to `main`, and publish a
`v<version>` release. The workflow moves `v1` for you, so the tag and the
changelog stay in step.

## What it catches

| Rule | Severity | The mistake |
| --- | --- | --- |
| `duplicate-discriminant` | error | Two variants of one enum share a code. `rustc` catches this as E0081, but only after a full build. |
| `code-collision` | error | Two different contracts define the same code, so a caller cannot tell which one rejected the call. |
| `range-violation` | error | A code escaped the block its contract was allocated. |
| `range-overlap` | warning | Two enums are growing toward each other with no reserved gap. |
| `implicit-discriminant` | warning | A variant has no explicit code, so inserting a line above it silently renumbers it. |

## Inputs

| Input | Default | Description |
| --- | --- | --- |
| `paths` | `.` | Space or newline separated paths or glob patterns to scan. |
| `paths-file` | empty | File with one additional path or glob per line. |
| `changed-files-only` | `false` | Scan only Rust files changed in the pull request, using the pull request event's changed-file list. Ignored with a warning on non-pull-request events. |
| `config` | _none_ | Path to a `codepact.config.json` declaring per-enum ranges and ignored rules. |
| `baseline` | _none_ | Path to a baseline of accepted findings. Only findings absent from it fail the build. |
| `write-baseline` | _none_ | Write the current findings to this path as a baseline. The run reports but does not fail. |
| `strict` | `false` | Treat warnings as failures. |
| `annotate` | `true` | Emit [GitHub annotations](docs/ANNOTATIONS.md) on the diff. |
| `annotate-warnings` | `true` | Emit annotations for warning-severity findings when `annotate` is `true`. |
| `summary` | `true` | Write the registry table to the job summary. |
| `markdown-out` | _none_ | Also write the Markdown registry to this file. |
| `json-out` | _none_ | Write the core-compatible JSON report to this path, relative to the working directory. |
| `sarif-out` | _none_ | Write reported findings as SARIF 2.1.0 for code scanning. |
| `fail-on-findings` | `true` | Set to `false` to report without failing the build. |
| `comment` | `false` | Post or update one sticky registry comment on a pull request. |
| `github-token` | `${{ github.token }}` | GitHub token used for `changed-files-only` pull request files and the sticky comment. |

`paths-file` is read relative to the workspace. Blank lines and lines starting with `#` (after trimming whitespace) are ignored; other lines are appended to `paths` as individual paths, including spaces within a line. The default `paths: .` still applies unless overridden.

`changed-files-only` restricts the scan to `.rs` files listed for the pull request in `GITHUB_EVENT_PATH`. The action asks the GitHub pull request files API for that PR's files instead of running `git diff`, ignores deleted files, and still applies `paths`/`paths-file` so configured scope is preserved. On any event other than `pull_request` or `pull_request_target`, the input is ignored with a warning and the configured paths are scanned normally. The default `github-token` needs pull-request read access, so a workflow with restricted permissions should grant `pull-requests: read`.

`paths` accepts `*` and `?` within a path component and `**` for zero or more
directories, for example `contracts/*/src` or `contracts/**/*.rs`. Each glob
must match at least one path; a missing literal or unmatched glob fails the job.
Wildcard-matched entries and nested directory scans do not follow symbolic links;
an explicitly supplied symlink is still supported. Recursive matches skip
`.git`, `node_modules`, `target`, `dist`, and `build` directories. Overlapping
paths are scanned only once.

`baseline` and `write-baseline` cannot be combined. A malformed baseline, a
duplicate identity, or an identity for an unknown rule fails the run instead of
being ignored.

## Post a sticky pull request comment

Set `comment: true` to upsert a single registry comment on a pull request. The
action edits the same comment on later runs instead of adding another one.
It does nothing on push events.

The workflow needs `pull-requests: write` permission:

```yaml
permissions:
  contents: read
  pull-requests: write

steps:
  - uses: actions/checkout@v4
  - uses: codepacct/codepact-action@v1
    with:
      paths: contracts/
      comment: true
```

If the token is missing or lacks that permission, the action emits a warning and
continues without failing the build.

## Upload findings to code scanning

Set `sarif-out` to write a SARIF file even when findings fail the Codepact step. The file contains findings remaining after any configured baseline is applied. Upload it in a subsequent step, including on failure:

```yaml
permissions:
  contents: read
  security-events: write

steps:
  - uses: actions/checkout@v4
  - uses: codepacct/codepact-action@v1
    with:
      paths: contracts/
      sarif-out: codepact.sarif
  - name: Upload Codepact SARIF
    if: always()
    uses: github/codeql-action/upload-sarif@v3
    with:
      sarif_file: codepact.sarif
```

The upload step requires the repository's code scanning permissions and a SARIF file produced by the preceding step. If Codepact fails before analysis (for example, an unreadable input), no SARIF file is produced.

## Outputs

| Output | Description |
| --- | --- |
| `version` | Commit of `codepact-core` this action vendors. |
| `errors` | Number of error-severity findings not accepted by the baseline. |
| `warnings` | Number of warning-severity findings not accepted by the baseline. |
| `enums` | Number of `#[contracterror]` enums discovered. |
| `baseline-accepted` | Number of findings accepted by the baseline. |
| `baseline-stale` | Number of baseline entries that no longer match a finding. |

## Reserving a code block per contract

Most collisions are really an allocation problem. Give each contract a range and
the action enforces it:

```json
{
  "ranges": {
    "TokenError": [100, 199],
    "RouterError": [200, 299],
    "FactoryError": [300, 399]
  }
}
```

```yaml
      - uses: codepacct/codepact-action@v1
        with:
          paths: contracts/
          config: codepact.config.json
          strict: true
```

## Committing the registry

Generate a Markdown table of every error code in the workspace and keep it in
the repository, so integrators have something to read:

```yaml
      - uses: codepacct/codepact-action@v1
        with:
          paths: contracts/
          markdown-out: docs/ERROR_CODES.md
```

## Adopting it on a codebase that already has collisions

A baseline records the findings you have decided to live with for now, so the
build can go green while new findings still fail it.

Generate the baseline once, in a workflow you trigger by hand:

```yaml
name: Record Codepact baseline

on: workflow_dispatch

jobs:
  record:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: codepacct/codepact-action@v1
        with:
          paths: contracts/
          write-baseline: codepact.baseline.json
          annotate: false
      - uses: actions/upload-artifact@v4
        with:
          name: codepact-baseline
          path: codepact.baseline.json
```

Download the artifact, commit `codepact.baseline.json`, then pass it on every
pull request:

```yaml
      - uses: codepacct/codepact-action@v1
        with:
          paths: contracts/
          baseline: codepact.baseline.json
          strict: true
```

The baseline matches a stable identity, not a line number, so moving code does
not resurface an accepted finding. Changing what a finding means does. Entries
that no longer match are reported as stale, which tells you when to shrink the
file. `write-baseline` refuses to overwrite an existing file, so remove or
rename the old one before recording a new baseline.

## How it works

The analyzer is lexical rather than a full Rust front end, which is what lets it
run with no toolchain. It ignores anything inside comments, string literals, raw
strings and character literals, so an attribute mentioned in a doc comment is
never mistaken for a real declaration.

The parser, analysis and baseline modules are vendored from `codepact-core` as
readable CommonJS rather than a minified bundle. See
[VENDORING.md](VENDORING.md) for why, and for the rules that keep the copy from
diverging.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Every change lands through a pull
request, including the maintainer's own. Unit tests run on Node 20 and 22 on
Linux, Windows and macOS.

We are exploring what is possible on Stellar, and we are happy to share the
journey. The project is open to contributions: fixes, tests, documentation and
ideas are all welcome. Every contribution is reviewed with care, and we
appreciate the time and thought behind it.

## License

[MIT](LICENSE)

### JSON report

Set `json-out: codepact.json` to write a JSON report containing `enums` and
`findings`, plus `baseline` when a baseline is used. Findings reflect any
baseline filtering, just like the action outputs. The parent directory must exist.
