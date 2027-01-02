const test = require("node:test")
const assert = require("node:assert/strict")
const { spawnSync } = require("node:child_process")
const { mkdtempSync, rmSync, writeFileSync } = require("node:fs")
const { tmpdir } = require("node:os")
const { join, resolve } = require("node:path")

const { KNOWN_RULES, MAX_CODE, loadConfig, validateConfig } = require("../src/config.js")

const action = resolve(__dirname, "../src/action.js")
const repoRoot = resolve(__dirname, "..")

function runActionWithConfig(configContents) {
	const dir = mkdtempSync(join(tmpdir(), "codepact-action-config-"))
	try {
		const configFile = join(dir, "codepact.config.json")
		writeFileSync(
			configFile,
			typeof configContents === "string" ? configContents : JSON.stringify(configContents),
		)

		return spawnSync(process.execPath, [action], {
			cwd: repoRoot,
			encoding: "utf8",
			timeout: 5000,
			env: {
				...process.env,
				INPUT_PATHS: "examples/clean",
				INPUT_CONFIG: configFile,
				INPUT_ANNOTATE: "false",
				INPUT_SUMMARY: "false",
				INPUT_STRICT: "false",
				"INPUT_FAIL-ON-FINDINGS": "true",
				"INPUT_MARKDOWN-OUT": "",
				GITHUB_OUTPUT: "",
				GITHUB_STEP_SUMMARY: "",
			},
		})
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
}

test("accepts an empty configuration", () => {
	assert.deepEqual(validateConfig({}), [])
})

test("accepts ranges, ignore and a schema reference", () => {
	const errors = validateConfig({
		$schema: "https://example.test/schema.json",
		ranges: { TokenError: [100, 199], RouterError: [200, 299] },
		ignore: ["implicit-discriminant"],
	})
	assert.deepEqual(errors, [])
})

test("rejects non-object configurations", () => {
	for (const value of [null, [], "str", 42, true]) {
		assert.deepEqual(validateConfig(value), ["The configuration must be a JSON object."])
	}
})

test("rejects an unknown top-level key", () => {
	const errors = validateConfig({ range: {} })
	assert.equal(errors.length, 1)
	assert.match(errors[0], /Unknown top-level key "range"/)
})

test("rejects non-string $schema", () => {
	const errors = validateConfig({ $schema: 123 })
	assert.equal(errors.length, 1)
	assert.match(errors[0], /"\$schema" must be a string/)
})

test("rejects an unknown rule id", () => {
	const errors = validateConfig({ ignore: ["not-a-rule"] })
	assert.equal(errors.length, 1)
	assert.match(errors[0], /not a known rule id/)
	assert.match(errors[0], new RegExp(KNOWN_RULES[0]))
})

test("rejects duplicate rule ids and malformed ignore", () => {
	const dup = validateConfig({ ignore: ["range-overlap", "range-overlap"] })
	assert.equal(dup.length, 1)
	assert.match(dup[0], /more than once/)

	assert.match(validateConfig({ ignore: "range-overlap" })[0], /array of rule ids/)
	assert.match(validateConfig({ ignore: [123] })[0], /rule id string/)
})

test("rejects malformed and inverted ranges", () => {
	assert.match(validateConfig({ ranges: [] })[0], /must be an object/)
	assert.match(validateConfig({ ranges: { A: [1] } })[0], /two element array/)
	assert.match(validateConfig({ ranges: { A: [10, 1] } })[0], /inverted/)
	assert.match(validateConfig({ ranges: { A: [-1, 10] } })[0], /u32/)
	assert.match(validateConfig({ ranges: { A: [0, MAX_CODE + 1] } })[0], /u32/)
	assert.match(validateConfig({ ranges: { A: [1.5, 10] } })[0], /integers/)
})

test("loads a valid file", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-load-"))
	try {
		const file = join(dir, "codepact.config.json")
		writeFileSync(file, JSON.stringify({ ranges: { TokenError: [100, 199] } }))
		assert.deepEqual(loadConfig(file), { ranges: { TokenError: [100, 199] } })
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test("reports the file name for missing and malformed files", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-load-"))
	try {
		const missing = join(dir, "missing.json")
		assert.throws(() => loadConfig(missing), /Could not read config ".*missing\.json"/)

		const malformed = join(dir, "malformed.json")
		writeFileSync(malformed, "{")
		assert.throws(() => loadConfig(malformed), /Could not parse config ".*malformed\.json"/)

		const invalid = join(dir, "invalid.json")
		writeFileSync(invalid, JSON.stringify({ ignore: ["nope"] }))
		assert.throws(() => loadConfig(invalid), /Invalid config ".*invalid\.json"/)
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test("rejects ranges keys that are not Rust identifiers (spaces, semicolon)", () => {
	const errors = validateConfig({ ranges: { "Token Error": [100, 199], "TokenError;": [200, 299] } })
	assert.equal(errors.length, 2)
	assert.match(errors[0], /"Token Error" is not a valid Rust identifier/)
	assert.match(errors[1], /"TokenError;" is not a valid Rust identifier/)
})

test("rejects ranges keys that start with a digit", () => {
	const errors = validateConfig({ ranges: { "1Token": [100, 199] } })
	assert.equal(errors.length, 1)
	assert.match(errors[0], /"1Token" is not a valid Rust identifier/)
})

test("accepts valid Rust identifiers (including leading underscore and digits inside)", () => {
	const errors = validateConfig({ ranges: { TokenError: [100, 199], _Internal2: [200, 299] } })
	assert.deepEqual(errors, [])
})

test("action exits 2 with a clear message on invalid configs", () => {
	const cases = [
		["unknown key", { range: {} }, /Unknown top-level key "range"/],
		["inverted range", { ranges: { VaultError: [200, 100] } }, /inverted/],
		["non-integer bounds", { ranges: { VaultError: [1.5, 10] } }, /bounds must be integers/],
		["unknown ignore id", { ignore: ["not-a-rule"] }, /not a known rule id/],
	]

	for (const [label, config, pattern] of cases) {
		const result = runActionWithConfig(config)
		assert.equal(result.status, 2, label + ": " + result.stdout + result.stderr)
		assert.match(result.stdout, /::error title=Codepact::Invalid config/, label)
		assert.match(result.stdout, pattern, label)
	}
})

test("action accepts a valid config unchanged", () => {
	const result = runActionWithConfig({
		$schema: "https://example.test/schema.json",
		ranges: { TokenError: [100, 199] },
		ignore: ["implicit-discriminant"],
	})
	assert.equal(result.status, 0, result.stdout + result.stderr)
	assert.match(result.stdout, /Codepact scanned 1 enum\(s\): 0 error\(s\), 0 warning\(s\)\./)
})
