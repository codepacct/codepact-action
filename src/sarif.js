/** Build a SARIF 2.1.0 log from the findings actually reported by the action. */
const path = require("node:path")
const { RULES } = require("./analyze.js")
const { VENDORED_CORE_COMMIT } = require("./version.js")

// SARIF artifact locations are URI references, not native filesystem paths.
function artifactUri(file) {
	const normalized = path.sep === "\\" ? file.replace(/\\/g, "/") : file
	const encoded = normalized.split("/").map((segment, index) => {
		// A Windows drive letter in an absolute path is part of the file URI.
		if (index === 0 && /^[A-Za-z]:$/.test(segment)) return segment
		return encodeURIComponent(segment)
	}).join("/")
	if (/^[A-Za-z]:\//.test(normalized)) return "file:///" + encoded
	if (normalized.startsWith("//")) return "file:" + encoded
	if (normalized.startsWith("/")) return "file://" + encoded
	return encoded
}

function toSarif(findings) {
	const knownRules = new Map(RULES.map((rule) => [rule.id, rule]))
	const ids = [...new Set(findings.map((finding) => finding.rule))]
	const indices = new Map(ids.map((id, index) => [id, index]))
	const rules = ids.map((id) => ({
		id,
		name: id,
		shortDescription: { text: knownRules.get(id)?.summary || id },
	}))
	return {
		$schema: "https://json.schemastore.org/sarif-2.1.0.json",
		version: "2.1.0",
		runs: [{
			tool: { driver: { name: "Codepact", semanticVersion: require("../package.json").version, informationUri: "https://github.com/codepacct/codepact-action", rules, properties: { vendoredCoreCommit: VENDORED_CORE_COMMIT } } },
			results: findings.map((finding) => ({
				ruleId: finding.rule,
				ruleIndex: indices.get(finding.rule),
				level: finding.severity === "error" ? "error" : "warning",
				message: { text: finding.message },
				locations: [{ physicalLocation: { artifactLocation: { uri: artifactUri(finding.file) }, region: { startLine: finding.line } } }],
			})),
		}],
	}
}

module.exports = { toSarif }
