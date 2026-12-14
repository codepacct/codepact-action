const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")

const { VENDORED_CORE_COMMIT } = require("../src/version.js")

const root = path.join(__dirname, "..")

test("the version constant is the commit VENDORING.md pins", () => {
	const vendoring = fs.readFileSync(path.join(root, "VENDORING.md"), "utf8")
	const pin = /codepact-core@([0-9a-f]{40})/.exec(vendoring)
	assert.ok(pin, "VENDORING.md should pin a full codepact-core commit")
	assert.equal(VENDORED_CORE_COMMIT, pin[1])
})

test("the action declares the output and reports the constant", () => {
	const action = fs.readFileSync(path.join(root, "action.yml"), "utf8")
	assert.match(action, /^ {2}version:/m)

	const entry = fs.readFileSync(path.join(root, "src/action.js"), "utf8")
	assert.match(entry, /setOutput\("version", VENDORED_CORE_COMMIT\)/)
})
