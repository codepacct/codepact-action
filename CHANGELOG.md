# Changelog

## [Unreleased]

### Added

- A `release` workflow that runs on a published release, refuses to continue
  unless `CHANGELOG.md` documents the version, and force-updates the floating
  `v1` tag to the released commit. It requests only `contents: write`.

### Fixed

- `code-collision` annotations now land on the colliding variant's line, one per
  shared code, and name the variant on each side. Baselines that accepted a
  collision of several codes must be regenerated.

## [0.2.0] - 2026-11-29

### Added

- `baseline` input. Findings whose stable identity appears in the baseline are
  reported but do not fail the build.
- `write-baseline` input. Records the current findings so an existing codebase
  can adopt the action without a red build.
- `baseline-accepted` and `baseline-stale` outputs.
- Stale baseline entries produce a warning annotation, so a baseline can be
  shrunk over time.
- Windows and macOS unit test jobs.
- Issue templates, pull request template, CODEOWNERS, dependabot and editor
  configuration.

### Changed

- The vendored analyzer, analysis and baseline modules track
  `codepact-core@4bb9526`.
- README now documents baselines and pins the action to `v1`.
- The glob test tolerates a platform that does not allow symlink creation.

## [0.1.0] - 2026-08-05

### Added

- Error-code integrity checks for `#[contracterror]` enums.
- Annotations for every finding.
- Markdown registry and job summary.
- Glob path support.
- `strict` and `fail-on-findings` inputs.
