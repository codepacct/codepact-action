const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")

const { rawInput, booleanInput, pathsInput, readOptions } = require("../src/inputs.js")

function parseActionInputs(yaml) {
	const lines = yaml.split(/\r?\n/)
	const inputsSection = lines.findIndex((line) => /^inputs:\s*$/.test(line))
	assert.notEqual(inputsSection, -1, "action.yml must declare an inputs section")

	const inputs = []
	for (const line of lines.slice(inputsSection + 1)) {
		if (line.trim() === "" || /^\s*#/.test(line)) continue
		if (/^\S/.test(line)) break
		const match = line.match(/^ {2}([A-Za-z0-9_-]+):(?:\s*(?:#.*)?)?$/)
		if (match) inputs.push(match[1])
	}
	assert.notEqual(inputs.length, 0, "action.yml inputs section must not be empty")
	return inputs
}

function optionKeyForInput(input) {
	return input.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())
}

test("action.yml inputs and readOptions keys stay in sync", () => {
	const actionYaml = fs.readFileSync(path.join(__dirname, "..", "action.yml"), "utf8")
	const declaredInputs = parseActionInputs(actionYaml).map(optionKeyForInput).sort()
	const optionKeys = Object.keys(readOptions({})).sort()

	assert.deepEqual(optionKeys, declaredInputs)
})

test("dashed input names use the runner's hyphenated environment key", () => {
	assert.equal(rawInput("markdown-out", { "INPUT_MARKDOWN-OUT": "registry.md" }), "registry.md")
	assert.equal(rawInput("markdown-out", { INPUT_MARKDOWN_OUT: "legacy.md" }), "legacy.md")
	assert.equal(rawInput("markdown-out", { "INPUT_MARKDOWN-OUT": "runner.md", INPUT_MARKDOWN_OUT: "legacy.md" }), "runner.md")
})

test("a missing input is an empty string, not undefined", () => {
	assert.equal(rawInput("config", {}), "")
})

test("input values are trimmed, since YAML block scalars add whitespace", () => {
	assert.equal(rawInput("config", { INPUT_CONFIG: "  codepact.json \n" }), "codepact.json")
})

test("boolean inputs accept the forms people actually write", () => {
	assert.equal(booleanInput("strict", false, { INPUT_STRICT: "true" }), true)
	assert.equal(booleanInput("strict", false, { INPUT_STRICT: "TRUE" }), true)
	assert.equal(booleanInput("strict", false, { INPUT_STRICT: "yes" }), true)
	assert.equal(booleanInput("strict", true, { INPUT_STRICT: "false" }), false)
	assert.equal(booleanInput("strict", true, { INPUT_STRICT: "0" }), false)
})

test("an unset boolean input falls back rather than silently becoming false", () => {
	assert.equal(booleanInput("annotate", true, {}), true)
})

test("boolean inputs accept 1, 0, yes and no in any case", () => {
	for (const value of ["true", "1", "yes", "TRUE", "Yes", "YES"]) {
		assert.equal(booleanInput("strict", false, { INPUT_STRICT: value }), true, value)
	}
	for (const value of ["false", "0", "no", "FALSE", "No", "NO"]) {
		assert.equal(booleanInput("strict", true, { INPUT_STRICT: value }), false, value)
	}
})

test("an empty or whitespace-only boolean input uses the fallback", () => {
	assert.equal(booleanInput("annotate", true, { INPUT_ANNOTATE: "" }), true)
	assert.equal(booleanInput("strict", false, { INPUT_STRICT: "  \n" }), false)
})

test("a misspelled boolean reports the input name and the value received", () => {
	assert.throws(
		() => booleanInput("strict", false, { INPUT_STRICT: "TuRe" }),
		{ message: 'Input "strict" must be true or false, received "TuRe".' },
	)
	assert.equal(booleanInput("strict", false, { INPUT_STRICT: " TrUe " }), true)
})

test("paths defaults to the workspace root when the input is empty", () => {
	assert.deepEqual(pathsInput({ INPUT_PATHS: "" }), ["."])
})

test("paths defaults to the workspace root when the input is only whitespace", () => {
	assert.deepEqual(pathsInput({ INPUT_PATHS: "   \n\t  " }), ["."])
})

test("paths splits on whitespace and on newlines", () => {
	assert.deepEqual(pathsInput({ INPUT_PATHS: "contracts/  shared/\nlib/" }), [
		"contracts/",
		"shared/",
		"lib/",
	])
})

test("paths returns each entry of a multiline YAML block scalar", () => {
	assert.deepEqual(pathsInput({ INPUT_PATHS: "contracts/token\ncontracts/vault\nshared/" }), [
		"contracts/token",
		"contracts/vault",
		"shared/",
	])
})

test("paths drops blank lines and trims surrounding whitespace", () => {
	assert.deepEqual(pathsInput({ INPUT_PATHS: "\n  contracts/token  \n\n\t\n  shared/\t\r\n\n" }), [
		"contracts/token",
		"shared/",
	])
})

test("readOptions applies every documented default", () => {
	assert.deepEqual(readOptions({}), {
		paths: ["."],
		pathsFile: "",
		config: "",
		changedFilesOnly: false,
		githubToken: "",
		baseline: "",
		writeBaseline: "",
		markdownOut: "",
		jsonOut: "",
		sarifOut: "",
		strict: false,
		annotate: true,
		annotateWarnings: true,
		summary: true,
		comment: false,
		failOnFindings: true,
	})
})


test("paths-file appends individual trimmed lines, ignoring blank lines and comments", () => {
	const fs = require("node:fs")
	const os = require("node:os")
	const path = require("node:path")
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codepact-paths-"))
	try {
		const file = path.join(dir, "paths.txt")
		fs.writeFileSync(file, "# comment\r\n contracts/a \r\n\r\n  # comment\r\ndir with spaces/*.rs\r\n")
		assert.deepEqual(readOptions({ INPUT_PATHS: "src/ lib/", "INPUT_PATHS-FILE": file }).paths,
			["src/", "lib/", "contracts/a", "dir with spaces/*.rs"])
		assert.deepEqual(readOptions({ "INPUT_PATHS-FILE": file }).paths,
			[".", "contracts/a", "dir with spaces/*.rs"])
	} finally {
		fs.rmSync(dir, { recursive: true, force: true })
	}
})

test("paths-file read failures name the file", () => {
	assert.throws(() => readOptions({ "INPUT_PATHS-FILE": "no-such-codepact-paths.txt" }),
		/Could not read paths-file "no-such-codepact-paths.txt"/)
})


test("sarif-out accepts both GitHub and legacy input spellings", () => {
	assert.equal(readOptions({ "INPUT_SARIF-OUT": " report.sarif " }).sarifOut, "report.sarif")
	assert.equal(readOptions({ INPUT_SARIF_OUT: "legacy.sarif" }).sarifOut, "legacy.sarif")
})


test("json-out accepts GitHub and legacy input spellings", () => {
	assert.equal(readOptions({ "INPUT_JSON-OUT": " report.json " }).jsonOut, "report.json")
	assert.equal(readOptions({ INPUT_JSON_OUT: "legacy.json" }).jsonOut, "legacy.json")
})
