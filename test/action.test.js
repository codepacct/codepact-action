const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { spawnSync } = require("node:child_process")

const { VENDORED_CORE_COMMIT } = require("../src/version.js")

const action = path.resolve(__dirname, "../src/action.js")
const repoRoot = path.resolve(__dirname, "..")

function parseOutputs(contents) {
	const out = {}
	for (const line of contents.trim().split(/\r?\n/)) {
		if (!line) continue
		const eq = line.indexOf("=")
		if (eq !== -1) out[line.slice(0, eq)] = line.slice(eq + 1)
	}
	return out
}

function runAction(extraEnv, cwd = repoRoot) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codepact-action-e2e-"))
	const outputFile = path.join(dir, "github_output.txt")
	const summaryFile = path.join(dir, "github_summary.md")
	const markdownFile = path.join(dir, "registry.md")
	fs.writeFileSync(outputFile, "")
	fs.writeFileSync(summaryFile, "")

	try {
		const env = {
			...process.env,
			GITHUB_OUTPUT: outputFile,
			GITHUB_STEP_SUMMARY: summaryFile,
			INPUT_ANNOTATE: "false",
			INPUT_SUMMARY: "true",
			INPUT_STRICT: "false",
			"INPUT_FAIL-ON-FINDINGS": "true",
			"INPUT_MARKDOWN-OUT": "",
			...extraEnv,
		}
		if (extraEnv.useMarkdownOut) {
			env["INPUT_MARKDOWN-OUT"] = markdownFile
			delete env.useMarkdownOut
		}

		const result = spawnSync(process.execPath, [action], {
			cwd,
			encoding: "utf8",
			timeout: 5000,
			env,
		})

		return {
			result,
			outputs: parseOutputs(fs.readFileSync(outputFile, "utf8")),
			summary: fs.readFileSync(summaryFile, "utf8"),
			markdownOut: fs.existsSync(markdownFile) ? fs.readFileSync(markdownFile, "utf8") : null,
		}
	} finally {
		fs.rmSync(dir, { recursive: true, force: true })
	}
}

test("clean fixture writes outputs, step summary, and markdown-out with exit 0", () => {
	const run = runAction({
		INPUT_PATHS: "examples/clean",
		INPUT_STRICT: "true",
		useMarkdownOut: true,
	})
	assert.equal(run.result.status, 0, run.result.stdout + run.result.stderr)
	assert.deepEqual(run.outputs, { version: VENDORED_CORE_COMMIT, errors: "0", warnings: "0", enums: "1", "baseline-accepted": "0", "baseline-stale": "0" })
	assert.match(run.summary, /No issues found\./)
	assert.ok(run.markdownOut !== null)
	assert.equal(run.summary.trim(), run.markdownOut.trim())
	assert.match(run.markdownOut, /^### Codepact error-code registry/)
	assert.equal((run.markdownOut.match(/\| \d+ \|/g) || []).length, 5)
})

test("broken fixture fails with exit 1, writes outputs, and omits summary when disabled", () => {
	const run = runAction({
		INPUT_PATHS: "examples/broken",
		INPUT_SUMMARY: "false",
		useMarkdownOut: true,
	})
	assert.equal(run.result.status, 1, run.result.stdout)
	assert.equal(run.outputs.errors, "2")
	assert.equal(run.outputs.warnings, "1")
	assert.equal(run.outputs.enums, "2")
	assert.equal(run.summary, "")
	assert.match(run.markdownOut, /code-collision/)
})

test("local runs without GitHub output files preserve exit codes and stdout summaries", () => {
	for (const [fixture, status, summary] of [
		["clean", 0, "Codepact scanned 1 enum(s): 0 error(s), 0 warning(s)."],
		["broken", 1, "Codepact scanned 2 enum(s): 2 error(s), 1 warning(s)."],
	]) {
		const run = runAction({
			INPUT_PATHS: "examples/" + fixture,
			// spawnSync omits undefined environment values, even inside CI.
			GITHUB_OUTPUT: undefined,
			GITHUB_STEP_SUMMARY: undefined,
		})
		assert.ifError(run.result.error)
		assert.equal(run.result.status, status, fixture + ": " + run.result.stdout + run.result.stderr)
		assert.equal(run.result.stdout.trim(), summary, fixture)
		assert.deepEqual(run.outputs, {}, fixture)
		assert.equal(run.summary, "", fixture)
	}
})

test("duplicate literal and overlapping glob paths scan one file once", () => {
	const file = "examples/broken/router_error.rs"
	const scan = (paths) => runAction({ INPUT_PATHS: paths, INPUT_ANNOTATE: "true" })
	const single = scan(file)
	const expectedOutputs = {
		version: VENDORED_CORE_COMMIT,
		errors: "1",
		warnings: "1",
		enums: "1",
		"baseline-accepted": "0",
		"baseline-stale": "0",
	}

	assert.equal(single.result.status, 1, single.result.stdout)
	assert.deepEqual(single.outputs, expectedOutputs)

	for (const paths of [file + " " + file, file + " examples/broken/router_*.rs"]) {
		const repeated = scan(paths)
		assert.equal(repeated.result.status, single.result.status, paths)
		assert.deepEqual(repeated.outputs, expectedOutputs, paths)
		assert.equal(repeated.result.stdout, single.result.stdout, paths)
		assert.equal(repeated.summary, single.summary, paths)
	}
})

test("strict mode promotes warning-only findings to exit 1 unless fail-on-findings is false", () => {
	const ws = fs.mkdtempSync(path.join(os.tmpdir(), "codepact-action-warn-"))
	try {
		fs.writeFileSync(
			path.join(ws, "error.rs"),
			["#[contracterror]", "pub enum WarnError { First = 100, Implicit }"].join("\n"),
		)

		const relaxed = runAction({ INPUT_PATHS: ".", INPUT_STRICT: "false" }, ws)
		assert.equal(relaxed.result.status, 0, relaxed.result.stdout)
		assert.deepEqual(relaxed.outputs, { version: VENDORED_CORE_COMMIT, errors: "0", warnings: "1", enums: "1", "baseline-accepted": "0", "baseline-stale": "0" })

		const strict = runAction({ INPUT_PATHS: ".", INPUT_STRICT: "true" }, ws)
		assert.equal(strict.result.status, 1, strict.result.stdout)

		const soft = runAction(
			{ INPUT_PATHS: ".", INPUT_STRICT: "true", "INPUT_FAIL-ON-FINDINGS": "false" },
			ws,
		)
		assert.equal(soft.result.status, 0, soft.result.stdout)
		assert.deepEqual(soft.outputs, { version: VENDORED_CORE_COMMIT, errors: "0", warnings: "1", enums: "1", "baseline-accepted": "0", "baseline-stale": "0" })
	} finally {
		fs.rmSync(ws, { recursive: true, force: true })
	}
})

test("warnings-only fixture exits 0 without strict and 1 with strict", () => {
	// examples/warnings has an implicit discriminant and two overlapping ranges,
	// so it reports warnings but no errors. That is exactly the case `strict`
	// exists for: the same workspace must pass by default and fail when strict.
	const relaxed = runAction({ INPUT_PATHS: "examples/warnings", INPUT_STRICT: "false" })
	assert.equal(relaxed.result.status, 0, relaxed.result.stdout)
	assert.equal(relaxed.outputs.errors, "0")
	assert.ok(Number(relaxed.outputs.warnings) > 0, "fixture should produce at least one warning")

	const strict = runAction({ INPUT_PATHS: "examples/warnings", INPUT_STRICT: "true" })
	assert.equal(strict.result.status, 1, strict.result.stdout)
	assert.equal(strict.outputs.errors, "0")
	assert.equal(strict.outputs.warnings, relaxed.outputs.warnings)
})

test("execution errors always exit 2 even when fail-on-findings is false", () => {
	const missingPath = runAction({
		INPUT_PATHS: "does-not-exist",
		"INPUT_FAIL-ON-FINDINGS": "false",
	})
	assert.equal(missingPath.result.status, 2)
	assert.match(missingPath.result.stdout, /::error title=Codepact::/)

	const badConfig = runAction({
		INPUT_PATHS: "examples/clean",
		INPUT_CONFIG: "does-not-exist.json",
		"INPUT_FAIL-ON-FINDINGS": "false",
	})
	assert.equal(badConfig.result.status, 2)
	assert.match(badConfig.result.stdout, /Could not read config/)
})

test("comment permission errors warn and leave the action exit status unchanged", () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codepact-action-comment-"))
	try {
		const eventPath = path.join(dir, "event.json")
		fs.writeFileSync(eventPath, JSON.stringify({ pull_request: { number: 42 } }))

		const run = runAction({
			INPUT_PATHS: "examples/clean",
			INPUT_COMMENT: "true",
			GITHUB_EVENT_NAME: "pull_request",
			GITHUB_EVENT_PATH: eventPath,
			GITHUB_REPOSITORY: "codepacct/codepact-action",
			GITHUB_TOKEN: "",
			"INPUT_GITHUB-TOKEN": "",
		})

		assert.equal(run.result.status, 0, run.result.stdout + run.result.stderr)
		assert.match(run.result.stdout, /::warning title=Codepact comment::/)
		assert.match(run.result.stdout, /no GitHub token was provided/)
	} finally {
		fs.rmSync(dir, { recursive: true, force: true })
	}
})

test("conflicting baseline inputs fail before config or scan paths are read", () => {
	for (const [name, inputs] of [
		["config", { INPUT_CONFIG: "does-not-exist.json", INPUT_PATHS: "examples/clean" }],
		["scan path", { INPUT_PATHS: "does-not-exist" }],
	]) {
		const run = runAction({
			...inputs,
			INPUT_BASELINE: "accepted.json",
			"INPUT_WRITE-BASELINE": "new.json",
			useMarkdownOut: true,
		})

		assert.equal(run.result.status, 2, name + ": " + run.result.stdout)
		assert.equal(
			run.result.stdout,
			'::error title=Codepact::Inputs "baseline" and "write-baseline" cannot be combined.\n',
			name,
		)
		assert.deepEqual(run.outputs, {}, name)
		assert.equal(run.summary, "", name)
		assert.equal(run.markdownOut, null, name)
	}
})

test("malformed baseline JSON exits 2, names the path, and emits no finding annotations", () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codepact-action-malformed-baseline-"))
	try {
		fs.writeFileSync(path.join(dir, "error.rs"), "#[contracterror]\npub enum Error { A = 100, B = 100 }\n")
		const baselinePath = "bad-baseline.json"
		fs.writeFileSync(path.join(dir, baselinePath), '{"version": 1, "findings": [')

		const run = runAction({ INPUT_PATHS: ".", INPUT_BASELINE: baselinePath, INPUT_ANNOTATE: "true" }, dir)

		assert.equal(run.result.status, 2, run.result.stdout + run.result.stderr)
		assert.match(run.result.stdout, /bad-baseline\.json/)
		assert.doesNotMatch(run.result.stdout, /::(error|warning) file=/)
		assert.match(run.result.stdout, /^::error title=Codepact::Could not read baseline "bad-baseline\.json":/m)
	} finally {
		fs.rmSync(dir, { recursive: true, force: true })
	}
})

test("write-baseline refuses to overwrite an existing file on retry", () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codepact-action-baseline-"))
	try {
		const existing = path.join(dir, "baseline.json")
		const fresh = path.join(dir, "fresh.json")
		const write = (paths, file) => runAction({ INPUT_PATHS: paths, "INPUT_WRITE-BASELINE": file }).result

		const first = write("examples/clean", existing)
		assert.equal(first.status, 0, first.stdout + first.stderr)
		const original = fs.readFileSync(existing)
		assert.deepEqual(JSON.parse(original.toString("utf8")).findings, [])

		const retry = write("examples/broken", existing)
		assert.equal(retry.status, 2, retry.stdout + retry.stderr)
		assert.deepEqual(fs.readFileSync(existing), original)

		const next = write("examples/broken", fresh)
		assert.equal(next.status, 0, next.stdout + next.stderr)
		assert.ok(JSON.parse(fs.readFileSync(fresh, "utf8")).findings.length > 0)
	} finally {
		fs.rmSync(dir, { recursive: true, force: true })
	}
})

test("paths-file is read from the workspace and its paths are scanned", () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codepact-action-paths-"))
	try {
		fs.mkdirSync(path.join(dir, "dir with spaces"))
		fs.writeFileSync(path.join(dir, "dir with spaces", "error.rs"), "#[contracterror]\npub enum Error { A = 100 }\n")
		fs.writeFileSync(path.join(dir, "scan.txt"), "# generated paths\ndir with spaces/error.rs\n")
		const run = runAction({ INPUT_PATHS: ".", "INPUT_PATHS-FILE": "scan.txt" }, dir)
		assert.equal(run.result.status, 0, run.result.stdout + run.result.stderr)
		assert.equal(run.outputs.enums, "1")
		const missing = runAction({ "INPUT_PATHS-FILE": "missing-list.txt" }, dir)
		assert.notEqual(missing.result.status, 0)
		assert.match(missing.result.stdout + missing.result.stderr, /missing-list\.txt/)
	} finally {
		fs.rmSync(dir, { recursive: true, force: true })
	}
})

// ── GITHUB_STEP_SUMMARY append tests (issue #41) ─────────────────────────────

test("action appends to GITHUB_STEP_SUMMARY when the file already has content", () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codepact-action-summary-"))
	const summaryFile = path.join(dir, "summary.md")
	const existingContent = "## Pre-existing workflow step\n\nSome prior output.\n"
	fs.writeFileSync(summaryFile, existingContent)

	try {
		// runAction spreads extraEnv last, so GITHUB_STEP_SUMMARY is overridden.
		runAction({
			INPUT_PATHS: "examples/clean",
			GITHUB_STEP_SUMMARY: summaryFile,
		})

		const after = fs.readFileSync(summaryFile, "utf8")

		// The existing content must still be present.
		assert.ok(after.includes(existingContent.trim()), "pre-existing content was removed (overwrite regression)")

		// The Codepact table must appear after the existing content.
		const existingEnd = after.indexOf(existingContent.trim()) + existingContent.trim().length
		const codepactStart = after.indexOf("No issues found.")
		assert.ok(codepactStart !== -1, "Codepact summary not found in file")
		assert.ok(
			codepactStart > existingEnd,
			"Codepact summary appears before pre-existing content (ordering regression)",
		)
	} finally {
		fs.rmSync(dir, { recursive: true, force: true })
	}
})

test("action appends Codepact table after existing content (ordering)", () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codepact-action-summary-"))
	const summaryFile = path.join(dir, "summary.md")
	const existingContent = "# CI Pipeline Summary\n\nBuild passed.\n"
	fs.writeFileSync(summaryFile, existingContent)

	try {
		runAction({
			INPUT_PATHS: "examples/clean",
			GITHUB_STEP_SUMMARY: summaryFile,
		})

		const after = fs.readFileSync(summaryFile, "utf8")
		const existingIndex = after.indexOf("Build passed.")
		const codepactIndex = after.indexOf("No issues found.")

		assert.ok(existingIndex !== -1, "pre-existing content missing")
		assert.ok(codepactIndex !== -1, "Codepact output missing")
		assert.ok(
			existingIndex < codepactIndex,
			`Expected existing content (pos ${existingIndex}) before Codepact output (pos ${codepactIndex})`,
		)
	} finally {
		fs.rmSync(dir, { recursive: true, force: true })
	}
})

test("action does not write to GITHUB_STEP_SUMMARY when summary input is false", () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codepact-action-summary-"))
	const summaryFile = path.join(dir, "summary.md")
	const existingContent = "## Untouched\n"
	fs.writeFileSync(summaryFile, existingContent)

	try {
		runAction({
			INPUT_PATHS: "examples/clean",
			INPUT_SUMMARY: "false",
			GITHUB_STEP_SUMMARY: summaryFile,
		})

		const after = fs.readFileSync(summaryFile, "utf8")
		assert.equal(after, existingContent, "summary file was modified despite summary:false")
	} finally {
		fs.rmSync(dir, { recursive: true, force: true })
	}
})


test("json-out writes a core-shaped report relative to the working directory", () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codepact-json-"))
	try {
		fs.writeFileSync(path.join(dir, "errors.rs"), "#[contracterror]\npub enum Error { A = 100, B = 100 }\n")
		const plain = runAction({ INPUT_PATHS: "." }, dir)
		assert.equal(plain.result.status, 1)
		assert.equal(fs.existsSync(path.join(dir, "report.json")), false)
		const reportRun = runAction({ INPUT_PATHS: ".", "INPUT_JSON-OUT": "report.json" }, dir)
		assert.equal(reportRun.result.status, 1, reportRun.result.stdout)
		const report = JSON.parse(fs.readFileSync(path.join(dir, "report.json"), "utf8"))
		assert.equal(report.enums.length, Number(reportRun.outputs.enums))
		assert.equal(report.findings.filter((f) => f.severity === "error").length, Number(reportRun.outputs.errors))
		assert.equal(report.findings.filter((f) => f.severity === "warning").length, Number(reportRun.outputs.warnings))
		assert.equal(Object.hasOwn(report, "baseline"), false)
		const baselineRun = runAction({ INPUT_PATHS: ".", "INPUT_JSON-OUT": "report.json", "INPUT_WRITE-BASELINE": "baseline.json" }, dir)
		assert.equal(baselineRun.result.status, 0, baselineRun.result.stdout)
		const withBaseline = JSON.parse(fs.readFileSync(path.join(dir, "report.json"), "utf8"))
		assert.equal(withBaseline.baseline.written, withBaseline.findings.length)
		assert.equal(withBaseline.baseline.accepted, Number(baselineRun.outputs["baseline-accepted"]))
		const failed = runAction({ INPUT_PATHS: ".", "INPUT_JSON-OUT": "missing/report.json" }, dir)
		assert.equal(failed.result.status, 2)
		assert.match(failed.result.stdout, /Could not write JSON file/)
	} finally {
		fs.rmSync(dir, { recursive: true, force: true })
	}
})

test("zero-enum scan emits a warning annotation when annotate is true", () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codepact-zero-enum-"))
	try {
		fs.writeFileSync(path.join(dir, "other.rs"), "pub struct Other {}\n")
		const withAnnotation = runAction({ INPUT_PATHS: ".", INPUT_ANNOTATE: "true" }, dir)
		assert.equal(withAnnotation.result.status, 0, withAnnotation.result.stdout)
		assert.equal(withAnnotation.outputs.enums, "0")
		assert.match(withAnnotation.result.stdout, /::warning title=Codepact::No #\[contracterror\] enums found/)
	} finally {
		fs.rmSync(dir, { recursive: true, force: true })
	}
})

test("zero-enum scan does not emit a warning annotation when annotate is false", () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codepact-zero-enum-"))
	try {
		fs.writeFileSync(path.join(dir, "other.rs"), "pub struct Other {}\n")
		const withoutAnnotation = runAction({ INPUT_PATHS: ".", INPUT_ANNOTATE: "false" }, dir)
		assert.equal(withoutAnnotation.result.status, 0, withoutAnnotation.result.stdout)
		assert.equal(withoutAnnotation.outputs.enums, "0")
		assert.doesNotMatch(withoutAnnotation.result.stdout, /::warning title=Codepact::No #\[contracterror\] enums found/)
	} finally {
		fs.rmSync(dir, { recursive: true, force: true })
	}
})

test("annotate-warnings defaults to true and filters warning annotations when false", () => {
	const defaultRun = runAction({
		INPUT_PATHS: "examples/broken/router_error.rs",
		INPUT_ANNOTATE: "true",
	})
	assert.equal(defaultRun.result.status, 1)
	assert.match(defaultRun.result.stdout, /^::error /m)
	assert.match(defaultRun.result.stdout, /^::warning /m)

	const errorsOnlyRun = runAction({
		INPUT_PATHS: "examples/broken/router_error.rs",
		INPUT_ANNOTATE: "true",
		"INPUT_ANNOTATE-WARNINGS": "false",
	})
	assert.equal(errorsOnlyRun.result.status, 1)
	assert.match(errorsOnlyRun.result.stdout, /^::error /m)
	assert.doesNotMatch(errorsOnlyRun.result.stdout, /^::warning /m)
	assert.equal(errorsOnlyRun.outputs.errors, defaultRun.outputs.errors)
	assert.equal(errorsOnlyRun.outputs.warnings, defaultRun.outputs.warnings)
})

test("an unknown config key fails the action with exit 2 and names the key", () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codepact-action-config-"))
	try {
		fs.writeFileSync(path.join(dir, "error.rs"), "#[contracterror]\npub enum Error { A = 100 }\n")
		const env = { INPUT_PATHS: "error.rs", INPUT_CONFIG: "codepact.config.json" }
		const configPath = path.join(dir, "codepact.config.json")

		fs.writeFileSync(configPath, JSON.stringify({ range: { Error: [100, 199] } }))
		const typo = runAction(env, dir)
		assert.equal(typo.result.status, 2, typo.result.stdout + typo.result.stderr)
		assert.match(typo.result.stdout, /Unknown top-level key "range"/)

		fs.writeFileSync(configPath, JSON.stringify({ ranges: { Error: [100, 199] } }))
		const valid = runAction(env, dir)
		assert.equal(valid.result.status, 0, valid.result.stdout + valid.result.stderr)
		assert.equal(valid.outputs.errors, "0")
	} finally {
		fs.rmSync(dir, { recursive: true, force: true })
	}
})

test("scan with enums does not emit zero-enum warning", () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codepact-with-enum-"))
	try {
		fs.writeFileSync(path.join(dir, "error.rs"), "#[contracterror]\npub enum Error { A = 100 }\n")
		const withEnum = runAction({ INPUT_PATHS: ".", INPUT_ANNOTATE: "true" }, dir)
		assert.equal(withEnum.result.status, 0, withEnum.result.stdout)
		assert.equal(withEnum.outputs.enums, "1")
		assert.doesNotMatch(withEnum.result.stdout, /::warning title=Codepact::No #\[contracterror\] enums found/)
	} finally {
		fs.rmSync(dir, { recursive: true, force: true })
	}
})

test("malformed baseline exits 2 with the path and no annotations", () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codepact-action-baseline-"))
	try {
		fs.writeFileSync(path.join(dir, "broken-baseline.json"), '{"version": 1, "findings": [')

		const run = runAction(
			{
				INPUT_PATHS: path.join(repoRoot, "examples", "clean"),
				INPUT_BASELINE: "broken-baseline.json",
				INPUT_ANNOTATE: "true",
			},
			dir,
		)

		assert.equal(run.result.status, 2, run.result.stdout)
		assert.match(run.result.stdout, /broken-baseline\.json/)
		assert.match(run.result.stdout, /Could not read baseline/)
		assert.doesNotMatch(run.result.stdout, /::(?:error|warning) file=/)
		assert.deepEqual(run.outputs, {})
		assert.equal(run.summary, "")
	} finally {
		fs.rmSync(dir, { recursive: true, force: true })
	}
})
