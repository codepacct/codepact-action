const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { spawnSync } = require("node:child_process")
const { expandPath } = require("../src/glob.js")

const action = path.resolve(__dirname, "../src/action.js")

function workspace(fn) {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "codepact-glob-"))
	try {
		for (const name of ["alpha", "beta"]) {
			const dir = path.join(root, "contracts", name, "src")
			fs.mkdirSync(dir, { recursive: true })
			fs.writeFileSync(path.join(dir, "error.rs"), `#[contracterror]\nenum ${name} { A = ${name === "alpha" ? 100 : 200} }`)
		}
		return fn(root)
	} finally { fs.rmSync(root, { recursive: true, force: true }) }
}

function run(root, paths) {
	return spawnSync(process.execPath, [action], {
		cwd: root, encoding: "utf8", timeout: 5000,
		env: { ...process.env, INPUT_PATHS: paths, INPUT_SUMMARY: "false", INPUT_ANNOTATE: "false", GITHUB_OUTPUT: "", GITHUB_STEP_SUMMARY: "" },
	})
}

test("literal paths remain unchanged", () => {
	assert.deepEqual(expandPath("does-not-exist"), ["does-not-exist"])
	workspace((root) => {
		assert.match(run(root, "contracts/alpha/src").stdout, /scanned 1 enum/)
		assert.equal(run(root, "missing").status, 2)
	})
})

test("star and question mark expand path segments", () => workspace((root) => {
	assert.equal(expandPath(path.join(root, "contracts", "*", "src")).length, 2)
	assert.equal(expandPath(path.join(root, "contracts", "bet?", "src")).length, 1)
	const result = run(root, "contracts/*/src")
	assert.equal(result.status, 0, result.stdout)
	assert.match(result.stdout, /scanned 2 enum/)
}))

test("globstar matches zero and multiple directory levels without duplicate scans", () => workspace((root) => {
	fs.writeFileSync(path.join(root, "contracts", "top.rs"), "#[contracterror]\nenum Top { A = 300 }")
	const result = run(root, "contracts/**/*.rs contracts/*/src")
	assert.equal(result.status, 0, result.stdout)
	assert.match(result.stdout, /scanned 3 enum/)
}))

test("globstar matches a file zero, one and two directories below the prefix", () => workspace((root) => {
	fs.writeFileSync(path.join(root, "contracts", "top.rs"), "#[contracterror]\nenum Top { A = 300 }")
	fs.writeFileSync(path.join(root, "contracts", "alpha", "one-deep.rs"), "#[contracterror]\nenum OneDeep { A = 301 }")

	const paths = expandPath(path.join(root, "contracts", "**", "*.rs")).map((entry) => path.relative(root, entry)).sort()
	assert.deepEqual(paths, [
		path.join("contracts", "alpha", "one-deep.rs"),
		path.join("contracts", "alpha", "src", "error.rs"),
		path.join("contracts", "beta", "src", "error.rs"),
		path.join("contracts", "top.rs"),
	])

	const result = run(root, "contracts/**/*.rs")
	assert.equal(result.status, 0, result.stdout)
	assert.match(result.stdout, /scanned 4 enum/)
}))

test("unmatched glob is an execution error", () => workspace((root) => {
	const result = run(root, "contracts/missing*/src")
	assert.equal(result.status, 2)
	assert.match(result.stdout, /did not match any paths/)
}))

test("globstar skips generated directories and symbolic links where supported", () => workspace((root) => {
	const ignored = path.join(root, "contracts", "target")
	fs.mkdirSync(ignored)
	fs.writeFileSync(path.join(ignored, "bad.rs"), "#[contracterror] enum Bad { A = 100 }")

	// Creating a symlink needs a privilege Windows runners do not grant by
	// default. The generated-directory assertion still runs either way.
	try {
		fs.symlinkSync(path.join(root, "contracts"), path.join(root, "contracts", "cycle"), "dir")
	} catch (error) {
		if (error.code !== "EPERM" && error.code !== "EACCES") throw error
	}
	for (const pattern of ["contracts/**/*.rs", "contracts/**", "contracts"]) {
		const result = run(root, pattern)
		assert.equal(result.status, 0, result.stdout || String(result.error))
		assert.match(result.stdout, /scanned 2 enum/)
	}
}))


test("GitHub's hyphenated fail-on-findings input enables soft mode", () => workspace((root) => {
	fs.writeFileSync(path.join(root, "contracts", "duplicate.rs"), "#[contracterror]\nenum Duplicate { A = 100 }")
	const result = spawnSync(process.execPath, [action], {
		cwd: root, encoding: "utf8", timeout: 5000,
		env: { ...process.env, INPUT_PATHS: "contracts", INPUT_SUMMARY: "false", INPUT_ANNOTATE: "false", "INPUT_FAIL-ON-FINDINGS": "false", GITHUB_OUTPUT: "", GITHUB_STEP_SUMMARY: "" },
	})
	assert.equal(result.status, 0, result.stdout)
	assert.match(result.stdout, /1 error/)
}))

test("literal skipped directory fails with exit 2 and names path and skipped directory", () => workspace((root) => {
	const targetDir = path.join(root, "target")
	fs.mkdirSync(targetDir)
	fs.writeFileSync(path.join(targetDir, "bad.rs"), "#[contracterror]\nenum Bad { A = 100 }")

	const direct = run(root, "target")
	assert.equal(direct.status, 2)
	assert.match(direct.stdout, /target/)
	assert.match(direct.stdout, /no Rust files after skipping/)

	const wrapper = path.join(root, "only-skipped")
	fs.mkdirSync(path.join(wrapper, "build"), { recursive: true })
	fs.writeFileSync(path.join(wrapper, "build", "bad.rs"), "#[contracterror]\nenum Bad { A = 100 }")

	const nested = run(root, "only-skipped")
	assert.equal(nested.status, 2)
	assert.match(nested.stdout, /only-skipped/)
	assert.match(nested.stdout, /build/)
}))

test("empty workspace passed as dot still exits 0", () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "codepact-empty-"))
	try {
		const empty = run(root, ".")
		assert.equal(empty.status, 0, empty.stdout)
		assert.match(empty.stdout, /scanned 0 enum/)

		fs.mkdirSync(path.join(root, "target"))
		const onlyTarget = run(root, ".")
		assert.equal(onlyTarget.status, 0, onlyTarget.stdout)
		assert.match(onlyTarget.stdout, /scanned 0 enum/)
	} finally {
		fs.rmSync(root, { recursive: true, force: true })
	}
})
