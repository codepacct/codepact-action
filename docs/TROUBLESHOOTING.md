# Troubleshooting

Codepact reports path and input errors as GitHub Actions error annotations.
The messages below are shown as they appear in the workflow log.

## A glob matches no paths

**Message**

```text
::error title=Codepact::Path pattern "contracts/missing*/src" did not match any paths.
```

**Fix:** Check the path relative to the repository root, confirm the expected
directory exists, and adjust the glob so that it matches at least one path.
`*` and `?` match within one path component; `**` matches zero or more
directories.

## A scan finds no error enums

**Messages**

```text
Codepact scanned 0 enum(s): 0 error(s), 0 warning(s).
```

The job summary also says:

```text
No `#[contracterror]` enums found.
```

**Fix:** Confirm `paths` includes the directory containing your Rust files and
that the files contain `#[contracterror]` enums. A successful scan with zero
enums is different from an unmatched glob: the path resolved, but no enums
were discovered.

## A directory is skipped

Recursive scans skip `.git`, `node_modules`, `target`, `dist`, and `build`.
There is no separate warning when a directory is skipped. If the skipped
directory contains the only contract-error enum, the exact output is:

```text
Codepact scanned 0 enum(s): 0 error(s), 0 warning(s).
```

The job summary says:

```text
No `#[contracterror]` enums found.
```

**Fix:** Put source files you want scanned outside those generated or
dependency directories. Check that the selected `paths` points to your source
tree rather than, for example, `target/`.

## Both baseline inputs are set

**Message**

```text
::error title=Codepact::Inputs "baseline" and "write-baseline" cannot be combined.
```

**Fix:** Use `write-baseline` only when generating a baseline. Commit the
generated file, then use `baseline` on later runs. Do not set both inputs in
the same action step.

## The config file is not valid JSON

For example, a `codepact.config.json` containing only `{"ranges":` produces:

```text
::error title=Codepact::Could not read config "codepact.config.json": Unexpected end of JSON input
```

**Fix:** Correct the JSON syntax (including matching braces, quotes, and
commas), then validate the file as JSON before running the action. The config
must use JSON, not YAML.
