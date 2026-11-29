# Support

## Questions

Open a GitHub issue with the `question` label. Include the action reference you
used, the workflow step, and the smallest enum declaration that reproduces the
problem.

## Bug reports

Use the bug report template. A useful report contains:

- the action reference (`v1`, a tag, or a commit SHA)
- the `uses:` block and its `with:` inputs
- the Rust source that triggers the result
- what you expected and what the run reported

## Security reports

Do not open a public issue. Follow [`SECURITY.md`](SECURITY.md).

## Scope

This repository packages the Codepact analyzer as a GitHub Action. Parser and
rule bugs belong in [`codepact-core`](https://github.com/codepacct/codepact-core).
Allocation conventions belong in
[`codepact-conventions`](https://github.com/codepacct/codepact-conventions).

## Response expectations

Maintainers aim to reply to new issues within three working days.
