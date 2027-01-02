const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")

const { MARKER, postStickyComment } = require("../src/github-comments.js")

function response(data, status = 200) {
	return {
		ok: status >= 200 && status < 300,
		status,
		statusText: status === 403 ? "Forbidden" : "OK",
		json: async () => data,
	}
}

function eventEnv(dir) {
	const eventPath = path.join(dir, "event.json")
	fs.writeFileSync(eventPath, JSON.stringify({ pull_request: { number: 42 } }))
	return {
		GITHUB_EVENT_NAME: "pull_request",
		GITHUB_EVENT_PATH: eventPath,
		GITHUB_REPOSITORY: "codepacct/codepact-action",
		GITHUB_API_URL: "https://api.github.test",
		GITHUB_TOKEN: "test-token",
	}
}

test("postStickyComment creates once and patches the marked comment on repeat", async (t) => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codepact-comment-"))
	const calls = []
	const comments = []
	const originalFetch = global.fetch
	t.after(() => {
		global.fetch = originalFetch
		fs.rmSync(dir, { recursive: true, force: true })
	})

	global.fetch = async (url, options) => {
		calls.push({ url, method: options.method, body: options.body })
		if (options.method === "GET") return response(comments)
		if (options.method === "POST") {
			const body = JSON.parse(options.body)
			comments.push({ id: 7, body: body.body })
			return response({ id: 7 })
		}
		if (options.method === "PATCH") {
			const body = JSON.parse(options.body)
			comments[0].body = body.body
			return response({ id: 7 })
		}
		throw new Error("unexpected method")
	}

	const env = eventEnv(dir)
	await postStickyComment("first table", env)
	await postStickyComment("updated table", env)

	assert.equal(comments.length, 1)
	assert.equal(comments[0].body, MARKER + "\nupdated table")
	assert.deepEqual(calls.map((call) => call.method), ["GET", "POST", "GET", "PATCH"])
	assert.match(calls[0].url, /\/issues\/42\/comments\?per_page=100&page=1$/)
	assert.match(calls[1].url, /\/issues\/42\/comments$/)
	assert.match(calls[3].url, /\/issues\/comments\/7$/)
})

test("postStickyComment is a no-op on push events", async (t) => {
	const originalFetch = global.fetch
	t.after(() => {
		global.fetch = originalFetch
	})
	global.fetch = async () => {
		throw new Error("fetch must not run")
	}

	const result = await postStickyComment("table", {
		GITHUB_EVENT_NAME: "push",
		GITHUB_TOKEN: "test-token",
	})
	assert.deepEqual(result, { posted: false, reason: "not a pull_request event" })
})

test("postStickyComment reports a missing token clearly", async () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codepact-comment-token-"))
	try {
		const env = eventEnv(dir)
		delete env.GITHUB_TOKEN
		await assert.rejects(
			postStickyComment("table", env),
			/no GitHub token was provided/,
		)
	} finally {
		fs.rmSync(dir, { recursive: true, force: true })
	}
})

test("postStickyComment surfaces insufficient token permission", async (t) => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codepact-comment-permission-"))
	const originalFetch = global.fetch
	t.after(() => {
		global.fetch = originalFetch
		fs.rmSync(dir, { recursive: true, force: true })
	})
	global.fetch = async () => response({ message: "Resource not accessible by integration" }, 403)

	await assert.rejects(
		postStickyComment("table", eventEnv(dir)),
		/GitHub API request failed \(403\): Resource not accessible by integration/,
	)
})
