# Contributing to Codepact Action

Node.js 20 and a clone is the whole setup. There is no install step.

```bash
git clone https://github.com/codepacct/codepact-action.git
cd codepact-action
npm test
```

## Before you open a pull request

```bash
npm test
npm run lint           # JavaScript/JSON and merge-marker checks; requires Python 3
npm run security       # audits the committed lockfile
```

CI has seven checks: unit tests on Node 20 and 22 across Linux, Windows and macOS, plus one lint, security and action self-test job. The self-test runs `examples/clean` with `strict: true` and requires `examples/broken` to fail, exercising the same code path a consumer repository uses.

Fork pull requests use a credential-free `pull_request_target` workflow: it downloads the public source archive, grants no GitHub token permissions, uses no secrets or caches, and runs only on GitHub-hosted runners.

## Rules of the repo

1. **Every change lands through a pull request**, including the maintainer's
   own.
2. **Do not fix analyzer bugs here.** `src/comments.js`, `src/parse.js` and
   `src/analyze.js` are vendored from `codepact-core`. Fix upstream, then port.
   See [VENDORING.md](VENDORING.md).
3. **No runtime dependencies.** A `using: node20` action has no install step, so
   a dependency would have to be committed. The action deliberately reads
   `INPUT_*` environment variables directly instead of using `@actions/core`.
4. **Annotation escaping needs a test.** An unescaped newline truncates a
   workflow command and the annotation silently loses everything after it, which
   is worse than no annotation. Any change to `src/annotate.js` needs a case in
   `test/annotate.test.js`.
5. **A false negative is a bug of the highest severity.** Teams gate merges on
   this action. Missing a real collision is worse than a noisy false positive.

## Reporting a problem

Open an issue with the smallest Rust snippet that reproduces it, the workflow
step you used, and the annotation you got or expected.
