const test = require("node:test")
const assert = require("node:assert/strict")

const { parseContractErrors } = require("../src/parse.js")
const { analyze } = require("../src/analyze.js")
const { diffRegistries, toMarkdown } = require("../src/registry.js")

test("the registry table is sorted by code, with implicit codes last", () => {
	const enums = parseContractErrors(
		[
			"#[contracterror]",
			"pub enum TokenError {",
			"    Later = 102,",
			"    Earlier = 100,",
			"    Unnumbered,",
			"}",
		].join("\n"),
		"token.rs",
	)

	const markdown = toMarkdown(enums, [])
	const earlier = markdown.indexOf("`Earlier`")
	const later = markdown.indexOf("`Later`")
	const unnumbered = markdown.indexOf("`Unnumbered`")

	assert.ok(earlier < later, "100 should come before 102")
	assert.ok(later < unnumbered, "implicit codes belong at the end")
})

test("a clean workspace still renders a registry, and says so", () => {
	const enums = parseContractErrors(
		["#[contracterror]", "pub enum E {", "    A = 1,", "}"].join("\n"),
		"e.rs",
	)

	const markdown = toMarkdown(enums, analyze(enums))

	assert.match(markdown, /No issues found\./)
})

test("an empty scan is reported rather than rendering an empty table", () => {
	assert.match(toMarkdown([], []), /No `#\[contracterror\]` enums found\./)
})

test("escapes repository-controlled table paths and findings", () => {
	const path = "contracts/a|b\\c\n<script>.rs"
	const enums = parseContractErrors("#[contracterror] enum E { A = 1, }", path)
	const markdown = toMarkdown(enums, [{severity: "error", rule: "example", file: path, line: 3, message: "bad | <details>\n**text**"}])
	assert.match(markdown, /a\\\|b\\\\c &lt;script&gt;\.rs/)
	assert.match(markdown, /bad \\\| &lt;details&gt; \\\*\\\*text\\\*\\\*/)
	assert.doesNotMatch(markdown, /<script>/)
	assert.ok(markdown.includes("&lt;details&gt;"))
	assert.equal(markdown.split("\n").filter((line) => line.includes("script")).length, 2)
})

test("registry diff reports added codes", () => {
	const base = parseContractErrors("#[contracterror] enum E { A = 1 }", "e.rs")
	const head = parseContractErrors("#[contracterror] enum E { A = 1, B = 2 }", "e.rs")
	const diff = diffRegistries(base, head)
	assert.equal(diff.added.length, 1)
	assert.equal(diff.added[0].variant, "B")
})

test("registry diff reports removed codes", () => {
	const base = parseContractErrors("#[contracterror] enum E { A = 1, B = 2 }", "e.rs")
	const head = parseContractErrors("#[contracterror] enum E { A = 1 }", "e.rs")
	const diff = diffRegistries(base, head)
	assert.equal(diff.removed.length, 1)
	assert.equal(diff.removed[0].variant, "B")
})

test("registry diff reports changed meaning for the same code", () => {
	const base = parseContractErrors("#[contracterror] enum E { A = 1 }", "e.rs")
	const head = parseContractErrors("#[contracterror] enum F { B = 1 }", "e.rs")
	const diff = diffRegistries(base, head)
	assert.equal(diff.changed.length, 1)
	assert.equal(diff.changed[0].base.enumName, "E")
	assert.equal(diff.changed[0].head.enumName, "F")
	assert.equal(diff.added.length, 0)
	assert.equal(diff.removed.length, 0)

	const markdown = toMarkdown(head, [], base)
	assert.match(markdown, /Registry changes/)
	assert.match(markdown, /#### Changed/)
	assert.match(markdown, /`E\.A`/)
	assert.match(markdown, /`F\.B`/)
})

test("registry diff says plainly when no codes changed", () => {
	const enums = parseContractErrors("#[contracterror] enum E { A = 1 }", "e.rs")
	const markdown = toMarkdown(enums, [], enums)
	assert.match(markdown, /No registry changes relative to the base branch\./)
	assert.match(markdown, /<details>/)
	assert.match(markdown, /<summary>Full error-code registry<\/summary>/)
})
