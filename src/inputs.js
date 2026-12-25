/**
 * Action input handling.
 *
 * GitHub passes `with:` values as INPUT_<NAME> environment variables, with the
 * name upper-cased and spaces replaced by underscores. Reading them directly
 * keeps this action dependency-free, which matters because it has to run in
 * contract repositories that have no JavaScript toolchain.
 */

const fs = require("node:fs")
const path = require("node:path")

function rawInput(name, env) {
	const source = env || process.env
	const key = "INPUT_" + name.replace(/ /g, "_").toUpperCase()
	// The runner retains hyphens. Accept the old underscore spelling as a
	// fallback for callers invoking the entry point directly.
	const value = source[key] === undefined ? source[key.replace(/-/g, "_")] : source[key]
	return value === undefined ? "" : value.trim()
}

function booleanInput(name, fallback, env) {
	const value = rawInput(name, env).toLowerCase()
	if (value === "") return fallback
	if (value === "true" || value === "1" || value === "yes") return true
	if (value === "false" || value === "0" || value === "no") return false
	throw new Error(
		'Input "' + name + '" must be true or false, received "' + rawInput(name, env) + '".',
	)
}

function pathsInput(env) {
	const value = rawInput("paths", env)
	if (value === "") return ["."]
	return value
		.split(/[\s\n]+/)
		.map((entry) => entry.trim())
		.filter((entry) => entry.length > 0)
}

function readOptions(env) {
	const workingDirectory = rawInput("working-directory", env)
	let baseDir = ""
	if (workingDirectory !== "") {
		baseDir = path.resolve(workingDirectory)
		let stats
		try {
			stats = fs.statSync(baseDir)
		} catch (error) {
			throw new Error('Working directory "' + workingDirectory + '" does not exist: ' + error.message)
		}
		if (!stats.isDirectory()) {
			throw new Error('Working directory "' + workingDirectory + '" is not a directory.')
		}
	}
	const paths = pathsInput(env)
	const pathsFile = rawInput("paths-file", env)
	if (pathsFile) {
		const resolvedPathsFile = baseDir ? path.resolve(baseDir, pathsFile) : pathsFile
		let contents
		try {
			contents = fs.readFileSync(resolvedPathsFile, "utf8")
		} catch (error) {
			throw new Error('Could not read paths-file "' + pathsFile + '": ' + error.message)
		}
		paths.push(...contents.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith("#")))
	}
	return {
		workingDirectory,
		paths,
		config: rawInput("config", env),
		changedFilesOnly: booleanInput("changed-files-only", false, env),
		baseline: rawInput("baseline", env),
		writeBaseline: rawInput("write-baseline", env),
		markdownOut: rawInput("markdown-out", env),
		jsonOut: rawInput("json-out", env),
		sarifOut: rawInput("sarif-out", env),
		githubToken: rawInput("github-token", env),
		strict: booleanInput("strict", false, env),
		annotate: booleanInput("annotate", true, env),
		annotateWarnings: booleanInput("annotate-warnings", true, env),
		summary: booleanInput("summary", true, env),
		comment: booleanInput("comment", false, env),
		failOnFindings: booleanInput("fail-on-findings", true, env),
	}
}

module.exports = { rawInput, booleanInput, pathsInput, readOptions }
