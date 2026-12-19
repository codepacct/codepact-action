const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { spawnSync } = require("node:child_process")
const { toSarif } = require("../src/sarif.js")

const cli = path.resolve(__dirname, "../src/action.js")

test("SARIF has one rule per finding rule, one result per finding, and encoded locations", () => {
	const input = [
		{ rule: "duplicate-discriminant", severity: "error", file: "contracts/my file#1.rs", line: 12, message: "duplicate" },
		{ rule: "duplicate-discriminant", severity: "error", file: "contracts/other.rs", line: 13, message: "duplicate again" },
		{ rule: "implicit-discriminant", severity: "warning", file: path.join("contracts", "windows.rs"), line: 5, message: "implicit" },
	]
	const sarif = toSarif(input)
	assert.equal(sarif.version, "2.1.0")
	assert.equal(sarif.runs.length, 1)
	const run = sarif.runs[0]
	assert.deepEqual(run.tool.driver.rules.map((rule) => rule.id), ["duplicate-discriminant", "implicit-discriminant"])
	assert.deepEqual(run.results.map((result) => [result.ruleId, result.ruleIndex, result.level]), [
		["duplicate-discriminant", 0, "error"], ["duplicate-discriminant", 0, "error"], ["implicit-discriminant", 1, "warning"],
	])
	assert.equal(run.results[0].locations[0].physicalLocation.artifactLocation.uri, "contracts/my%20file%231.rs")
	assert.equal(run.results[0].locations[0].physicalLocation.region.startLine, 12)
	assert.equal(run.results[2].locations[0].physicalLocation.artifactLocation.uri, "contracts/windows.rs")
	assert.equal(run.results[2].locations[0].physicalLocation.region.startLine, 5)
})

test("an empty scan yields a valid log with no results or rules", () => {
	const run = toSarif([]).runs[0]
	assert.deepEqual(run.results, [])
	assert.deepEqual(run.tool.driver.rules, [])
})

test("the action writes SARIF before failing on findings and reports output errors", () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codepact-sarif-"))
	try {
		fs.writeFileSync(path.join(dir, "errors.rs"), "#[contracterror]\nenum E { A = 100, B = 100 }\n")
		const env = { ...process.env, INPUT_PATHS: "errors.rs", INPUT_SUMMARY: "false", INPUT_ANNOTATE: "false", "INPUT_SARIF-OUT": "results.sarif", GITHUB_OUTPUT: "", GITHUB_STEP_SUMMARY: "" }
		const result = spawnSync(process.execPath, [cli], { cwd: dir, env, encoding: "utf8" })
		assert.equal(result.status, 1, result.stdout + result.stderr)
		const report = JSON.parse(fs.readFileSync(path.join(dir, "results.sarif"), "utf8"))
		assert.equal(report.runs[0].results[0].ruleId, "duplicate-discriminant")
		assert.equal(report.runs[0].results[0].locations[0].physicalLocation.region.startLine, 2)
		const bad = spawnSync(process.execPath, [cli], { cwd: dir, env: { ...env, "INPUT_SARIF-OUT": "missing/results.sarif" }, encoding: "utf8" })
		assert.equal(bad.status, 2)
		assert.match(bad.stdout, /Could not write SARIF file "missing\/results.sarif"/)
	} finally { fs.rmSync(dir, { recursive: true, force: true }) }
})


test("SARIF results reflect baseline filtering", () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codepact-sarif-baseline-"))
	try {
		fs.writeFileSync(path.join(dir, "errors.rs"), "#[contracterror]\nenum E { A = 100, B = 100 }\n")
		const env = { ...process.env, INPUT_PATHS: "errors.rs", INPUT_SUMMARY: "false", INPUT_ANNOTATE: "false", "INPUT_SARIF-OUT": "result.sarif", GITHUB_OUTPUT: "", GITHUB_STEP_SUMMARY: "" }
		const first = spawnSync(process.execPath, [cli], { cwd: dir, env: { ...env, "INPUT_WRITE-BASELINE": "baseline.json" }, encoding: "utf8" })
		assert.equal(first.status, 0, first.stdout + first.stderr)
		assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "result.sarif"), "utf8")).runs[0].results.length, 1)
		const second = spawnSync(process.execPath, [cli], { cwd: dir, env: { ...env, INPUT_BASELINE: "baseline.json" }, encoding: "utf8" })
		assert.equal(second.status, 0, second.stdout + second.stderr)
		assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "result.sarif"), "utf8")).runs[0].results, [])
	} finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test("absolute paths use file URIs", () => {
	const file = path.resolve("contracts", "a b.rs")
	const log = toSarif([{ rule: "implicit-discriminant", severity: "warning", file, line: 1, message: "warning" }])
	assert.match(log.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri, /^file:\/\//)
	assert.match(log.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri, /a%20b\.rs$/)
})
