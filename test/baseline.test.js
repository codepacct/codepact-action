const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { spawnSync } = require("node:child_process")

const action = path.resolve(__dirname, "../src/action.js")

const source = `#[contracterror]
enum A { X = 100, Y = 100, Implicit, }
#[contracterror]
enum B { Z = 100, }
`

function fixture(t) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codepact-action-baseline-"))
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
	fs.writeFileSync(path.join(dir, "input.rs"), source)

	const run = (env = {}) =>
		spawnSync(process.execPath, [action], {
			cwd: dir,
			encoding: "utf8",
			env: {
				...process.env,
				INPUT_PATHS: "input.rs",
				INPUT_ANNOTATE: "true",
				INPUT_SUMMARY: "false",
				...env,
			},
		})

	return { dir, run }
}

test("a baseline accepts existing findings and survives line shifts", (t) => {
	const { dir, run } = fixture(t)

	let result = run({ "INPUT_WRITE-BASELINE": "baseline.json" })
	assert.equal(result.status, 0, result.stdout + result.stderr)
	assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "baseline.json"), "utf8")).findings.length, 3)

	fs.writeFileSync(path.join(dir, "input.rs"), "\n\n" + source)
	result = run({ INPUT_BASELINE: "baseline.json", INPUT_STRICT: "true" })
	assert.equal(result.status, 0, result.stdout + result.stderr)
	assert.match(result.stdout, /Baseline: 3 accepted, 0 stale/)
})

test("a new finding is not suppressed by the baseline", (t) => {
	const { dir, run } = fixture(t)

	assert.equal(run({ "INPUT_WRITE-BASELINE": "baseline.json" }).status, 0)
	fs.writeFileSync(path.join(dir, "input.rs"), source.replace("Implicit,", "Implicit, Added,"))

	const result = run({ INPUT_BASELINE: "baseline.json", INPUT_STRICT: "true" })
	assert.equal(result.status, 1, result.stdout + result.stderr)
	assert.match(result.stdout, /Added/)
	assert.match(result.stdout, /Baseline: 3 accepted, 0 stale/)
})

test("a stale entry is reported but does not fail the run", (t) => {
	const { dir, run } = fixture(t)

	assert.equal(run({ "INPUT_WRITE-BASELINE": "baseline.json" }).status, 0)
	fs.writeFileSync(
		path.join(dir, "input.rs"),
		source.replace("#[contracterror]\nenum B { Z = 100, }\n", ""),
	)

	const result = run({ INPUT_BASELINE: "baseline.json" })
	assert.equal(result.status, 0, result.stdout + result.stderr)
	assert.match(result.stdout, /Baseline: 2 accepted, 1 stale/)
	assert.match(result.stdout, /::warning title=Codepact baseline::Stale entry/)
})

test("write-baseline never fails the build and refuses to overwrite", (t) => {
	const { run } = fixture(t)

	assert.equal(run({ "INPUT_WRITE-BASELINE": "baseline.json" }).status, 0)
	assert.equal(run({ "INPUT_WRITE-BASELINE": "baseline.json" }).status, 2)
})

test("baseline and write-baseline cannot be combined", (t) => {
	const { run } = fixture(t)
	const result = run({ INPUT_BASELINE: "a.json", "INPUT_WRITE-BASELINE": "b.json" })

	assert.equal(result.status, 2)
	assert.match(result.stdout, /cannot be combined/)
})

test("a malformed baseline fails closed", (t) => {
	const { dir, run } = fixture(t)
	fs.writeFileSync(path.join(dir, "baseline.json"), JSON.stringify({ version: 2, findings: [] }))

	const result = run({ INPUT_BASELINE: "baseline.json" })
	assert.equal(result.status, 2)
	assert.match(result.stdout, /Invalid baseline/)
})
