#!/usr/bin/env node

/**
 * Codepact GitHub Action entry point.
 *
 * Scans the requested paths for `#[contracterror]` enums, applies the
 * error-code integrity rules, and reports every finding as a GitHub annotation
 * on the line that caused it.
 *
 * There are no dependencies and no build step, so the action runs on the
 * node20 runner with nothing installed.
 */

const fs = require("node:fs")
const path = require("node:path")

const { parseContractErrors } = require("./parse.js")
const { analyze, summarize } = require("./analyze.js")
const { createBaseline, compareBaseline } = require("./baseline.js")
const { toAnnotations } = require("./annotate.js")
const { toMarkdown } = require("./registry.js")
const { readOptions } = require("./inputs.js")
const { VENDORED_CORE_COMMIT } = require("./version.js")
const { expandPath, hasWildcard, SKIPPED_DIRECTORIES } = require("./glob.js")

function collectRustFiles(root) {
	const found = []
	const skipped = new Set()
	const stack = [root]

	while (stack.length > 0) {
		const current = stack.pop()

		let stats
		try {
			// An explicitly supplied symlink remains supported, but nested links
			// are not followed: they can point back to an ancestor directory.
			if (current !== root && fs.lstatSync(current).isSymbolicLink()) continue
			stats = fs.statSync(current)
		} catch (error) {
			throw new Error('Path "' + current + '" could not be read: ' + error.message)
		}

		if (stats.isDirectory()) {
			const name = path.basename(path.resolve(current))
			if (path.normalize(current) !== "." && SKIPPED_DIRECTORIES.has(name)) {
				skipped.add(name)
				continue
			}
			for (const entry of fs.readdirSync(current)) {
				if (SKIPPED_DIRECTORIES.has(entry)) {
					skipped.add(entry)
					continue
				}
				stack.push(path.join(current, entry))
			}
			continue
		}

		if (current.endsWith(".rs")) found.push(current)
	}

	return { files: found.sort(), skipped: [...skipped].sort() }
}

function setOutput(name, value) {
	const file = process.env.GITHUB_OUTPUT
	if (!file) return
	fs.appendFileSync(file, name + "=" + String(value) + "\n")
}

function appendSummary(markdown) {
	const file = process.env.GITHUB_STEP_SUMMARY
	if (!file) return
	fs.appendFileSync(file, markdown + "\n")
}

function run() {
	const options = readOptions()
	if (options.baseline && options.writeBaseline) {
		throw new Error('Inputs "baseline" and "write-baseline" cannot be combined.')
	}

	let config = {}
	if (options.config !== "") {
		try {
			config = JSON.parse(fs.readFileSync(options.config, "utf8"))
		} catch (error) {
			throw new Error('Could not read config "' + options.config + '": ' + error.message)
		}
	}

	const enums = []
	const seenFiles = new Set()
	for (const pattern of options.paths) {
		const isLiteral = !hasWildcard(pattern)
		for (const target of expandPath(pattern)) {
			const { files, skipped } = collectRustFiles(target)
			if (isLiteral && path.normalize(pattern) !== "." && files.length === 0 && skipped.length > 0) {
				throw new Error(
					'Path "' +
						pattern +
						'" contains no Rust files after skipping ignored director' +
						(skipped.length === 1 ? "y" : "ies") +
						": " +
						skipped.join(", ") +
						".",
				)
			}
			for (const file of files) {
				const absolute = path.resolve(file)
				if (seenFiles.has(absolute)) continue
				seenFiles.add(absolute)
				const source = fs.readFileSync(file, "utf8")
				// Cheap pre-filter: skip files that cannot possibly contain the
				// attribute. This only needs to be a safe superset of what
				// parseContractErrors recognises (including qualified paths such
				// as `#[core::contracterror]`), so a plain substring check on the
				// word is enough and avoids running the full parser on every file.
				if (!source.includes("contracterror")) continue
				enums.push(...parseContractErrors(source, path.relative(process.cwd(), file) || file))
			}
		}
	}

	let findings = analyze(enums, config)
	let baselineStatus = null

	if (options.writeBaseline !== "") {
		const baseline = createBaseline(findings)
		fs.writeFileSync(options.writeBaseline, JSON.stringify(baseline, null, 2) + "\n", { flag: "wx" })
		baselineStatus = { written: baseline.findings.length, accepted: 0, stale: [] }
	} else if (options.baseline !== "") {
		let baseline
		try {
			baseline = JSON.parse(fs.readFileSync(options.baseline, "utf8"))
		} catch (error) {
			throw new Error('Could not read baseline "' + options.baseline + '": ' + error.message)
		}

		const result = compareBaseline(findings, baseline)
		findings = result.findings
		baselineStatus = { accepted: result.accepted, stale: result.stale }
	}

	const counts = summarize(findings)
	const unresolvedCount = enums
		.flatMap((declaration) => declaration.variants)
		.filter((variant) => variant.valueState === "unresolved").length

	if (options.annotate) {
		for (const annotation of toAnnotations(findings)) {
			process.stdout.write(annotation + "\n")
		}
	}

	if (unresolvedCount > 0) {
		process.stdout.write(
			"::warning title=Codepact::" +
				unresolvedCount +
				" explicit discriminant(s) use expressions this tool cannot evaluate " +
				"and were excluded from duplicate, collision, and range checks. Review " +
				"them manually.\n",
		)
	}

	let baselineLine = ""
	if (baselineStatus !== null) {
		if (baselineStatus.written !== undefined) {
			baselineLine =
				"Baseline: " + baselineStatus.written + " finding(s) recorded in " + options.writeBaseline + "."
		} else {
			baselineLine =
				"Baseline: " +
				baselineStatus.accepted +
				" accepted, " +
				baselineStatus.stale.length +
				" stale."

			for (const identity of baselineStatus.stale) {
				process.stdout.write(
					"::warning title=Codepact baseline::Stale entry " + escapeData(JSON.stringify(identity)) + "\n",
				)
			}
		}
	}

	const markdown = toMarkdown(enums, findings)
	if (options.summary) {
		appendSummary(markdown)
		if (baselineLine !== "") appendSummary(baselineLine)
	}
	if (options.markdownOut !== "") fs.writeFileSync(options.markdownOut, markdown + "\n")

	setOutput("version", VENDORED_CORE_COMMIT)
	setOutput("errors", counts.errors)
	setOutput("warnings", counts.warnings)
	setOutput("enums", enums.length)
	setOutput("baseline-accepted", baselineStatus === null ? 0 : baselineStatus.accepted)
	setOutput("baseline-stale", baselineStatus === null ? 0 : baselineStatus.stale.length)

	process.stdout.write(
		"Codepact scanned " +
			enums.length +
			" enum(s): " +
			counts.errors +
			" error(s), " +
			counts.warnings +
			" warning(s)" +
			(unresolvedCount > 0 ? ", " + unresolvedCount + " unresolved discriminant(s)" : "") +
			"." +
			(baselineLine === "" ? "" : " " + baselineLine) +
			"\n",
	)

	const failed = counts.errors > 0 || (options.strict && counts.warnings > 0)
	return failed && options.writeBaseline === "" && options.failOnFindings ? 1 : 0
}

function escapeData(value) {
	return String(value).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A")
}

try {
	process.exitCode = run()
} catch (error) {
	process.stdout.write("::error title=Codepact::" + error.message.replace(/\n/g, "%0A") + "\n")
	process.exitCode = 2
}
