/**
 * Parser for Soroban `#[contracterror]` enum declarations.
 *
 * This is deliberately a lexical parser rather than a full Rust front end: the
 * tool has to run in CI without a Rust toolchain, and error enums are a small,
 * highly regular corner of the language. See README.md for the exact set of
 * shapes that are recognised.
 *
 * Vendored from codepact-core. See VENDORING.md.
 */

const { blankComments } = require("./comments.js")

const ATTRIBUTE_START = /#\s*\[\s*(?:::\s*)?(?:(?:r#)?[_\p{XID_Start}][_\p{XID_Continue}]*\s*::\s*)*contracterror\s*([\](])/gu
const IDENT_CHAR = /[A-Za-z0-9_]/

/**
 * @typedef {object} Variant
 * @property {string} name
 * @property {number|null} value Numeric discriminant, or null when implicit or unresolved.
 * @property {"unresolved"} [valueState] Present when an explicit expression cannot be resolved.
 * @property {number} line 1-based line number of the variant.
 *
 * @typedef {object} ErrorEnum
 * @property {string} name
 * @property {string} file
 * @property {number} line 1-based line number of the `#[contracterror]` attribute.
 * @property {Variant[]} variants
 */

/**
 * @param {string} source Rust source text.
 * @param {string} [filePath] Path recorded on each result, for reporting.
 * @returns {ErrorEnum[]}
 */
function parseContractErrors(source, filePath = "<memory>") {
	return parseContractErrorItems(source, filePath).enums
}

/** Parse enums and recognizable non-enum items bearing the attribute. */
function parseContractErrorItems(source, filePath = "<memory>") {
	const clean = blankComments(source)
	const lineOffsets = buildLineOffsets(clean)
	const scopes = buildScopes(clean)
	const constants = findConstants(clean, scopes)
	const found = []
	const misplaced = []

	let cursor = 0
	while (true) {
		const attribute = findAttribute(clean, cursor)
		if (!attribute) break
		const attributeAt = attribute.index
		cursor = attribute.end

		// Only look for the enum keyword before the next attribute, so an
		// attribute that is not followed by an enum cannot swallow the next one.
		const nextAttribute = findAttribute(clean, cursor)
		const limit = nextAttribute ? nextAttribute.index : clean.length

		const item = findAttachedItem(clean, cursor, limit)
		if (!item) continue
		if (item.kind !== "enum") {
			misplaced.push({ kind: item.kind, name: item.name, file: filePath, line: lineOf(lineOffsets, attributeAt) })
			continue
		}

		const identifier = readIdentifier(clean, skipWhitespace(clean, item.index + 4))
		if (!identifier) continue

		const bodyStart = clean.indexOf("{", identifier.end)
		if (bodyStart === -1 || bodyStart >= limit) continue

		const bodyEnd = matchBrace(clean, bodyStart)
		if (bodyEnd === -1) continue

		found.push({
			name: identifier.name,
			file: filePath,
			line: lineOf(lineOffsets, attributeAt),
			variants: parseVariants(clean.slice(bodyStart + 1, bodyEnd), bodyStart + 1, lineOffsets, constants.get(scopes.ids[attributeAt]) ?? new Map()),
		})

		cursor = bodyEnd + 1
	}

	return { enums: found, misplaced }
}

function buildLineOffsets(source) {
	const offsets = [0]
	for (let i = 0; i < source.length; i++) {
		if (source[i] === "\n") offsets.push(i + 1)
	}
	return offsets
}

/** @returns {number} 1-based line number containing `index`. */
function lineOf(offsets, index) {
	let low = 0
	let high = offsets.length - 1
	while (low < high) {
		const mid = (low + high + 1) >> 1
		if (offsets[mid] <= index) low = mid
		else high = mid - 1
	}
	return low + 1
}

function skipWhitespace(source, i) {
	while (i < source.length && /\s/.test(source[i])) i++
	return i
}

function readIdentifier(source, i) {
	if (i >= source.length || !/[A-Za-z_]/.test(source[i])) return null
	let j = i
	while (j < source.length && IDENT_CHAR.test(source[j])) j++
	return { name: source.slice(i, j), end: j }
}

// Only consider the item immediately attached to this attribute. Never search
// forward through a struct body or a later unannotated enum.
function findAttachedItem(source, from, limit) {
	let i = skipWhitespace(source, from)
	while (i < limit && source[i] === "#" && source[skipWhitespace(source, i + 1)] === "[") {
		const open = skipWhitespace(source, i + 1)
		const end = matchDelimiter(source, open, "[", "]")
		if (end === -1 || end >= limit) return null
		i = skipWhitespace(source, end + 1)
	}
	const prefix = /^(?:pub(?:\s*\([^)]*\))?\s+)?(?:(?:unsafe|async|default)\s+)*/.exec(source.slice(i, limit))[0]
	i += prefix.length
	const match = /^(enum|struct|union|fn|trait|impl|mod|type|const|static|use|extern|macro_rules)\b/.exec(source.slice(i, limit))
	if (!match) return null
	const identifier = readIdentifier(source, skipWhitespace(source, i + match[0].length))
	return { kind: match[1], index: i, name: identifier ? identifier.name : "" }
}

function findAttribute(source, from) {
	let pos = from
	while (pos < source.length) {
		ATTRIBUTE_START.lastIndex = pos
		const match = ATTRIBUTE_START.exec(source)
		if (!match) return null

		if (match[1] === "]") {
			return { index: match.index, end: ATTRIBUTE_START.lastIndex }
		}

		const closeParen = matchDelimiter(source, ATTRIBUTE_START.lastIndex - 1, "(", ")")
		if (closeParen !== -1) {
			const closeBracket = skipWhitespace(source, closeParen + 1)
			if (source[closeBracket] === "]") {
				return { index: match.index, end: closeBracket + 1 }
			}
		}

		pos = ATTRIBUTE_START.lastIndex
	}
	return null
}

function matchDelimiter(source, openAt, open, close) {
	let depth = 0
	for (let i = openAt; i < source.length; i++) {
		if (source[i] === open) depth++
		else if (source[i] === close) {
			depth--
			if (depth === 0) return i
		}
	}
	return -1
}

function matchBrace(source, openAt) {
	return matchDelimiter(source, openAt, "{", "}")
}

/** Split an enum body on top-level commas, keeping each entry's offset. */
function splitEntries(body) {
	const entries = []
	let depth = 0
	let start = 0
	for (let i = 0; i < body.length; i++) {
		const ch = body[i]
		if (ch === "(" || ch === "[" || ch === "{") depth++
		else if (ch === ")" || ch === "]" || ch === "}") depth--
		else if (ch === "," && depth === 0) {
			entries.push({ text: body.slice(start, i), offset: start })
			start = i + 1
		}
	}
	if (body.slice(start).trim().length > 0) {
		entries.push({ text: body.slice(start), offset: start })
	}
	return entries
}

function parseVariants(body, bodyStart, lineOffsets, constants) {
	const variants = []

	for (const entry of splitEntries(body)) {
		let text = entry.text
		let consumed = 0

		// Drop per-variant attributes such as #[cfg(...)].
		while (true) {
			const attribute = /^\s*#\[[^\]]*\]/.exec(text)
			if (!attribute) break
			consumed += attribute[0].length
			text = text.slice(attribute[0].length)
		}

		const leading = /^\s*/.exec(text)[0]
		consumed += leading.length
		text = text.slice(leading.length)

		const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*(?:=\s*([\s\S]*))?$/.exec(text)
		if (!match) continue

		const value = match[2] === undefined ? null : resolveExpression(match[2], constants)
		variants.push({
			name: match[1],
			value,
			...(match[2] !== undefined && value === null ? { valueState: "unresolved" } : {}),
			line: lineOf(lineOffsets, bodyStart + entry.offset + consumed),
		})
	}

	return variants
}

// Identify lexical brace scopes without resolving names across module boundaries.
function buildScopes(source) {
	const ids = new Int32Array(source.length)
	const itemContext = new Uint8Array(source.length)
	const stack = [0]
	let parentheses = 0
	let brackets = 0
	for (let i = 0; i < source.length; i++) {
		ids[i] = stack[stack.length - 1]
		itemContext[i] = parentheses === 0 && brackets === 0 ? 1 : 0
		switch (source[i]) {
			case "(": parentheses++; break
			case ")": parentheses--; break
			case "[": brackets++; break
			case "]": brackets--; break
			case "{": stack.push(i + 1); break
			case "}": if (stack.length > 1) stack.pop(); break
		}
	}
	return { ids, itemContext }
}

// Use the same literal grammar for constant declarations and expressions.
const INTEGER_TOKEN = "(?:0[xX][0-9a-fA-F_]+|[0-9][0-9_]*)(?:u32)?"
const INTEGER_PATTERN = new RegExp(`^${INTEGER_TOKEN}$`)

function integerLiteral(value) {
	if (!INTEGER_PATTERN.test(value)) return null
	const number = Number(value.replace(/u32$/, "").replace(/_/g, ""))
	return Number.isInteger(number) && number >= 0 && number <= 0xffffffff ? number : null
}

function findConstants(source, scopes) {
	const result = new Map()
	const pattern = /\bconst\s+([A-Za-z_][A-Za-z0-9_]*)\s*:\s*u32\s*=\s*([^;]*);/g
	let match
	while ((match = pattern.exec(source)) !== null) {
		if (!scopes.itemContext[match.index]) continue
		const id = scopes.ids[match.index]
		if (!result.has(id)) result.set(id, new Map())
		const scope = result.get(id)
		// Duplicate declarations (for example cfg alternatives) are ambiguous.
		const value = integerLiteral(match[2].trim())
		scope.set(match[1], scope.has(match[1]) ? null : value)
	}
	return result
}

function resolveExpression(expression, constants) {
	const token = `(?:${INTEGER_TOKEN}|[A-Za-z_][A-Za-z0-9_]*)`
	if (!new RegExp(`^\\s*${token}(?:\\s*[+-]\\s*${token})*\\s*$`).test(expression)) return null
	const parts = expression.match(new RegExp(`${token}|[+-]`, "g"))
	const operand = (part) => integerLiteral(part) ?? (constants.has(part) ? constants.get(part) : null)
	let value = operand(parts[0])
	if (value === null) return null
	for (let i = 1; i < parts.length; i += 2) {
		const next = operand(parts[i + 1])
		if (next === null) return null
		value = parts[i] === "+" ? value + next : value - next
		if (value < 0 || value > 0xffffffff) return null
	}
	return value
}

module.exports = { parseContractErrors, parseContractErrorItems }
