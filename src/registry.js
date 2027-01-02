/** Markdown rendering of the discovered error-code registry. */

function escapeCell(value) {
	return String(value)
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/\\/g, "\\\\")
		.replace(/([|`*_\[\]])/g, "\\$1")
		.replace(/[\r\n]+/g, " ")
}

function registryRows(enums) {
	const rows = []
	for (const declaration of enums || []) {
		for (const variant of declaration.variants) {
			rows.push({
				value: variant.value,
				code:
					variant.value === null
						? variant.valueState === "unresolved"
							? "_unresolved_"
							: "_implicit_"
						: String(variant.value),
				enumName: declaration.name,
				variant: variant.name,
				source: declaration.file + ":" + variant.line,
			})
		}
	}
	return rows
}

function rowKey(row) {
	return row.enumName + "\0" + row.variant
}

function codeKey(row) {
	return row.value === null ? "" : String(row.value)
}

function diffRegistries(baseEnums, headEnums) {
	const base = registryRows(baseEnums)
	const head = registryRows(headEnums)
	const baseByKey = new Map(base.map((row) => [rowKey(row), row]))
	const headByKey = new Map(head.map((row) => [rowKey(row), row]))
	const consumedBase = new Set()
	const consumedHead = new Set()
	const changed = []

	for (const [key, baseRow] of baseByKey) {
		if (!headByKey.has(key)) continue
		const headRow = headByKey.get(key)
		consumedBase.add(key)
		consumedHead.add(key)
		if (codeKey(baseRow) !== codeKey(headRow)) {
			changed.push({ base: baseRow, head: headRow })
		}
	}

	// A code assigned to a different enum/variant is a meaning change, rather
	// than independent removal and addition. Pair unmatched entries by code.
	const unmatchedBaseByCode = new Map()
	for (const [key, row] of baseByKey) {
		if (consumedBase.has(key)) continue
		if (!unmatchedBaseByCode.has(codeKey(row))) unmatchedBaseByCode.set(codeKey(row), [])
		unmatchedBaseByCode.get(codeKey(row)).push([key, row])
	}
	for (const [key, row] of headByKey) {
		if (consumedHead.has(key)) continue
		const candidates = unmatchedBaseByCode.get(codeKey(row))
		if (!candidates || candidates.length === 0) continue
		const [baseKey, baseRow] = candidates.shift()
		consumedBase.add(baseKey)
		consumedHead.add(key)
		changed.push({ base: baseRow, head: row })
	}

	return {
		added: [...headByKey].filter(([key]) => !consumedHead.has(key)).map(([, row]) => row),
		removed: [...baseByKey].filter(([key]) => !consumedBase.has(key)).map(([, row]) => row),
		changed,
	}
}

function registryTable(rows) {
	const lines = ["| Code | Enum | Variant | Source |", "| ---: | --- | --- | --- |"]
	for (const row of rows) {
		lines.push(
			"| " + row.code +
				" | `" + row.enumName +
				"` | `" + row.variant +
				"` | " + escapeCell(row.source) +
				" |",
		)
	}
	return lines
}

function diffTable(diff) {
	const lines = []
	if (diff.added.length > 0) {
		lines.push("#### Added", "")
		lines.push(...registryTable(diff.added), "")
	}
	if (diff.removed.length > 0) {
		lines.push("#### Removed", "")
		lines.push(...registryTable(diff.removed), "")
	}
	if (diff.changed.length > 0) {
		lines.push("#### Changed", "")
		lines.push("| Code | Base meaning | Head meaning |")
		lines.push("| ---: | --- | --- |")
		for (const change of diff.changed) {
			const baseCode = change.base.code
			const headCode = change.head.code
			const code = baseCode === headCode ? baseCode : baseCode + " &rarr; " + headCode
			lines.push(
				"| " + code +
					" | `" + change.base.enumName + "." + change.base.variant +
					"` | `" + change.head.enumName + "." + change.head.variant +
					"` |",
			)
		}
		lines.push("")
	}
	return lines
}

function toMarkdown(enums, findings, baseEnums) {
	const lines = ["### Codepact error-code registry", ""]

	if (baseEnums !== undefined) {
		const diff = diffRegistries(baseEnums, enums)
		lines.push("### Registry changes", "")
		if (diff.added.length === 0 && diff.removed.length === 0 && diff.changed.length === 0) {
			lines.push("No registry changes relative to the base branch.", "")
		} else {
			lines.push(...diffTable(diff))
		}
	}

	if (enums.length === 0) {
		lines.push("No `#[contracterror]` enums found.")
		return lines.join("\n")
	}

	const rows = registryRows(enums).sort((a, b) => {
		if (a.value === null) return 1
		if (b.value === null) return -1
		return a.value - b.value
	})

	lines.push("<details>")
	lines.push("<summary>Full error-code registry</summary>", "")
	lines.push(...registryTable(rows))
	lines.push("")
	lines.push("</details>", "")

	const unresolved = enums
		.flatMap((declaration) => declaration.variants)
		.filter((variant) => variant.valueState === "unresolved").length
	if (unresolved > 0) {
		lines.push(
			unresolved + " explicit discriminant(s) could not be resolved and were not checked.",
			"",
		)
	}
	lines.push("### Findings")
	lines.push("")

	if (findings.length === 0) {
		lines.push(unresolved > 0 ? "No issues found in resolved codes." : "No issues found.")
		return lines.join("\n")
	}

	lines.push("| Severity | Rule | Location | Detail |")
	lines.push("| --- | --- | --- | --- |")
	for (const finding of findings) {
		lines.push(
			"| " + finding.severity +
				" | `" + finding.rule +
				"` | " + escapeCell(finding.file) +
				":" + finding.line +
				" | " + escapeCell(finding.message) +
				" |",
		)
	}

	return lines.join("\n")
}

module.exports = { diffRegistries, registryRows, toMarkdown }
