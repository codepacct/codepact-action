const test = require("node:test")
const assert = require("node:assert/strict")

const { rawInput, booleanInput, limitInput, pathsInput, readOptions } = require("../src/inputs.js")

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

test("a misspelled boolean is rejected instead of being read as false", () => {
	assert.throws(
		() => booleanInput("strict", false, { INPUT_STRICT: "ture" }),
		/must be true or false/,
	)
})

test("paths defaults to the workspace root", () => {
	assert.deepEqual(pathsInput({}), ["."])
})

test("paths splits on whitespace and on newlines", () => {
	assert.deepEqual(pathsInput({ INPUT_PATHS: "contracts/  shared/\nlib/" }), [
		"contracts/",
		"shared/",
		"lib/",
	])
})

test("readOptions applies every documented default", () => {
	assert.deepEqual(readOptions({}), {
		paths: ["."],
		config: "",
		baseline: "",
		writeBaseline: "",
		markdownOut: "",
		strict: false,
		annotate: true,
		maxAnnotations: null,
		summary: true,
		failOnFindings: true,
	})
})

test("limit inputs are empty for no limit, or a whole number of 0 or more", () => {
	assert.equal(limitInput("max-annotations", {}), null)
	assert.equal(limitInput("max-annotations", { "INPUT_MAX-ANNOTATIONS": " 25 " }), 25)
	assert.equal(limitInput("max-annotations", { "INPUT_MAX-ANNOTATIONS": "0" }), 0)
	assert.throws(() => limitInput("max-annotations", { "INPUT_MAX-ANNOTATIONS": "-1" }), /whole number/)
	assert.throws(() => limitInput("max-annotations", { "INPUT_MAX-ANNOTATIONS": "2.5" }), /whole number/)
	assert.throws(() => limitInput("max-annotations", { "INPUT_MAX-ANNOTATIONS": "lots" }), /whole number/)
	assert.equal(readOptions({}).maxAnnotations, null)
})
