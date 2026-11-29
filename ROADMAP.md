# Roadmap

## 0.2.0: adoption without a red build

- [x] Baseline input for accepted findings
- [x] Baseline generation input
- [x] Stale baseline reporting
- [x] Windows and macOS unit tests
- [ ] Publish `v1` and document the release process
- [ ] Add a worked baseline example to `examples/`

## 0.3.0: annotations that point at the right line

- [ ] Resolve collision annotations to the colliding variant, not the enum
  declaration (issue #2)
- [ ] Add a test that parses the emitted annotation for every rule
- [ ] Report unresolved discriminants as annotations rather than a single
  summary warning

## 0.4.0: less vendoring

- [ ] Publish `@codepact/core` to npm
- [ ] Replace the vendored modules with a dependency and a lockfile
- [ ] Keep the parity test as a release check
- [ ] Delete `VENDORING.md` once the copy is gone

## Later

- SARIF output for code scanning
- A reusable workflow that records a baseline on a schedule
- Support for workspaces that keep error enums outside the contract crate
