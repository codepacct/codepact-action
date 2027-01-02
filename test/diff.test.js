const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const http = require("node:http")
const os = require("node:os")
const path = require("node:path")
const { spawn } = require("node:child_process")

const { selectChangedFiles, resolveChangedFiles, matchesScanTargets } = require("../src/diff.js")

const action = path.resolve(__dirname, "../src/action.js")

function tempDir(prefix) {
	return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

function startServer(handler) {
	return new Promise((resolve) => {
		const server = http.createServer(handler)
		server.listen(0, "127.0.0.1", () => {
			const address = server.address()
			resolve({ server, url: "http://127.0.0.1:" + address.port })
		})
	})
}

function closeServer(server) {
	return new Promise((resolve) => server.close(resolve))
}

function writeEvent(dir, payload) {
	const file = path.join(dir, "event.json")
	fs.writeFileSync(file, JSON.stringify(payload))
	return file
}

function runAction(env, cwd) {
	return new Promise((resolve, reject) => {
		const child = spawn(process.execPath, [action], {
			cwd,
			env: {
				...process.env,
				GITHUB_OUTPUT: "",
				GITHUB_STEP_SUMMARY: "",
				INPUT_ANNOTATE: "false",
				INPUT_SUMMARY: "false",
				...env,
			},
		})
		let stdout = ""
		let stderr = ""
		child.stdout.setEncoding("utf8")
		child.stderr.setEncoding("utf8")
		child.stdout.on("data", (chunk) => {
			stdout += chunk
		})
		child.stderr.on("data", (chunk) => {
			stderr += chunk
		})
		child.on("error", reject)
		child.on("close", (status) => resolve({ status, stdout, stderr }))
	})
}

test("selectChangedFiles ignores deleted entries and deduplicates paths", () => {
	const files = selectChangedFiles([
		{ filename: "contracts/b.rs", status: "modified" },
		{ filename: "contracts/a.rs", status: "added" },
		{ filename: "contracts/gone.rs", status: "removed" },
		{ filename: "contracts/a.rs", status: "modified" },
		{ filename: "contracts/renamed.rs", status: "renamed", previous_filename: "contracts/old.rs" },
		null,
		{ status: "modified" },
	])
	assert.deepEqual(files, ["contracts/a.rs", "contracts/b.rs", "contracts/renamed.rs"])
})

test("matchesScanTargets honours file, directory, and glob-expanded targets", () => {
	const root = path.resolve(os.tmpdir(), "codepact-targets")
	const file = path.join(root, "contracts", "alpha", "src", "error.rs")
	assert.equal(matchesScanTargets(file, [path.join(root, "contracts")]), true)
	assert.equal(matchesScanTargets(file, [file]), true)
	assert.equal(matchesScanTargets(file, [path.join(root, "contracts", "beta")]), false)
	assert.equal(matchesScanTargets(file, [path.join(root, "contracts-extra")]), false)
})

test("non-pull-request events are reported as not applicable without fetching", async () => {
	let called = false
	const result = await resolveChangedFiles(
		{ GITHUB_EVENT_NAME: "push" },
		"unused-token",
		async () => {
			called = true
			throw new Error("fetch should not be called")
		},
	)
	assert.deepEqual(result, { applicable: false, eventName: "push", files: [] })
	assert.equal(called, false)
})

test("resolveChangedFiles reads the PR event and paginates the GitHub files API", async (t) => {
	const requests = []
	const pageOne = Array.from({ length: 100 }, (_, index) => ({
		filename: "contracts/many/file-" + String(index).padStart(3, "0") + ".rs",
		status: "modified",
	}))
	const pageTwo = [
		{ filename: "contracts/changed.rs", status: "modified" },
		{ filename: "contracts/removed.rs", status: "removed" },
		{ filename: "contracts/changed.rs", status: "modified" },
	]
	const { server, url } = await startServer((request, response) => {
		const parsed = new URL(request.url, "http://127.0.0.1")
		requests.push({ path: parsed.pathname, page: parsed.searchParams.get("page"), auth: request.headers.authorization, accept: request.headers.accept })
		if (parsed.pathname !== "/repos/acme/contracts/pulls/7/files" || request.headers.authorization !== "Bearer test-token") {
			response.writeHead(401, { "content-type": "application/json" })
			response.end(JSON.stringify({ message: "Bad credentials" }))
			return
		}
		const body = parsed.searchParams.get("page") === "1" ? pageOne : pageTwo
		response.writeHead(200, { "content-type": "application/json" })
		response.end(JSON.stringify(body))
	})
	t.after(() => closeServer(server))

	const dir = tempDir("codepact-event-")
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
	const eventPath = writeEvent(dir, {
		repository: { full_name: "acme/contracts" },
		pull_request: { number: 7 },
	})

	const result = await resolveChangedFiles(
		{ GITHUB_EVENT_NAME: "pull_request", GITHUB_EVENT_PATH: eventPath, GITHUB_API_URL: url },
		"test-token",
		fetch,
	)

	assert.equal(result.applicable, true)
	assert.equal(result.owner, "acme")
	assert.equal(result.repo, "contracts")
	assert.equal(result.number, 7)
	assert.equal(result.files.length, 101)
	assert.ok(result.files.includes("contracts/changed.rs"))
	assert.ok(result.files.includes("contracts/many/file-000.rs"))
	assert.ok(!result.files.includes("contracts/removed.rs"))
	assert.equal(requests.length, 2)
	assert.deepEqual(requests.map((request) => request.page), ["1", "2"])
	assert.ok(requests.every((request) => request.auth === "Bearer test-token"))
	assert.ok(requests.every((request) => request.accept === "application/vnd.github+json"))
})

test("resolveChangedFiles surfaces API failures without exposing the token", async (t) => {
	const { server, url } = await startServer((request, response) => {
		response.writeHead(403, { "content-type": "application/json" })
		response.end(JSON.stringify({ message: "Resource not accessible by integration" }))
	})
	t.after(() => closeServer(server))

	const dir = tempDir("codepact-event-")
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
	const eventPath = writeEvent(dir, {
		repository: { full_name: "acme/contracts" },
		pull_request: { number: 9 },
	})

	await assert.rejects(
		resolveChangedFiles(
			{ GITHUB_EVENT_NAME: "pull_request_target", GITHUB_EVENT_PATH: eventPath, GITHUB_API_URL: url },
			"secret-token-value",
			fetch,
		),
		(error) => {
			assert.match(error.message, /403/)
			assert.match(error.message, /pull request #9/)
			assert.doesNotMatch(error.message, /secret-token-value/)
			return true
		},
	)
})

test("resolveChangedFiles requires a token on pull request events", async (t) => {
	const dir = tempDir("codepact-event-")
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
	const eventPath = writeEvent(dir, {
		repository: { full_name: "acme/contracts" },
		pull_request: { number: 4 },
	})

	await assert.rejects(
		resolveChangedFiles(
			{ GITHUB_EVENT_NAME: "pull_request", GITHUB_EVENT_PATH: eventPath, GITHUB_API_URL: "http://127.0.0.1:1" },
			"",
			fetch,
		),
		/Input "github-token" \(or GITHUB_TOKEN\) is required/,
	)
})

test("changed-files-only scans only PR files and ignores deleted files end to end", async (t) => {
	const workspace = tempDir("codepact-action-diff-")
	t.after(() => fs.rmSync(workspace, { recursive: true, force: true }))
	const contracts = path.join(workspace, "contracts")
	fs.mkdirSync(contracts)
	fs.writeFileSync(
		path.join(contracts, "changed.rs"),
		["#[contracterror]", "pub enum ChangedError {", "    First = 100,", "    Second = 101,", "}"].join("\n"),
	)
	fs.writeFileSync(
		path.join(contracts, "unchanged.rs"),
		["#[contracterror]", "pub enum UnchangedError {", "    Collides = 100,", "}"].join("\n"),
	)
	fs.writeFileSync(
		path.join(contracts, "changed2.rs"),
		["#[contracterror]", "pub enum Changed2Error {", "    AlsoCollides = 100,", "}"].join("\n"),
	)
	fs.writeFileSync(path.join(workspace, "README.md"), "not rust\n")

	const authSeen = []
	const { server, url } = await startServer((request, response) => {
		const parsed = new URL(request.url, "http://127.0.0.1")
		const match = /^\/repos\/acme\/contracts\/pulls\/(\d+)\/files$/.exec(parsed.pathname)
		authSeen.push(request.headers.authorization)
		if (!match || request.headers.authorization !== "Bearer test-token") {
			response.writeHead(401, { "content-type": "application/json" })
			response.end(JSON.stringify({ message: "Bad credentials" }))
			return
		}
		const number = Number(match[1])
		let files
		if (number === 1) {
			files = [
				{ filename: "contracts/changed.rs", status: "modified" },
				{ filename: "contracts/deleted.rs", status: "removed" },
				{ filename: "contracts/notes.txt", status: "added" },
			]
		} else {
			files = [
				{ filename: "contracts/changed.rs", status: "modified" },
				{ filename: "contracts/changed2.rs", status: "modified" },
			]
		}
		response.writeHead(200, { "content-type": "application/json" })
		response.end(JSON.stringify(files))
	})
	t.after(() => closeServer(server))

	const eventDir = tempDir("codepact-event-")
	t.after(() => fs.rmSync(eventDir, { recursive: true, force: true }))
	const baseEnv = {
		INPUT_PATHS: ".",
		"INPUT_CHANGED-FILES-ONLY": "true",
		"INPUT_GITHUB-TOKEN": "test-token",
		GITHUB_EVENT_NAME: "pull_request",
		GITHUB_API_URL: url,
		GITHUB_REPOSITORY: "acme/contracts",
	}

	// Changed file alone is clean; the unchanged neighboring enum is not scanned,
	// and the deleted changed file is ignored.
	const clean = await runAction(
		{ ...baseEnv, GITHUB_EVENT_PATH: writeEvent(eventDir, { pull_request: { number: 1 } }) },
		workspace,
	)
	assert.equal(clean.status, 0, clean.stdout + clean.stderr)
	assert.match(clean.stdout, /scanned 1 enum\(s\): 0 error\(s\), 0 warning\(s\)/)

	// Two changed files collide, so the diff-scoped scan fails.
	const collision = await runAction(
		{ ...baseEnv, GITHUB_EVENT_PATH: writeEvent(eventDir, { pull_request: { number: 2 } }) },
		workspace,
	)
	assert.equal(collision.status, 1, collision.stdout + collision.stderr)
	assert.match(collision.stdout, /scanned 2 enum\(s\): 1 error\(s\), 0 warning\(s\)/)

	// The configured paths still narrow the changed-file list.
	const narrowed = await runAction(
		{
			...baseEnv,
			INPUT_PATHS: "contracts/changed.rs",
			GITHUB_EVENT_PATH: writeEvent(eventDir, { pull_request: { number: 2 } }),
		},
		workspace,
	)
	assert.equal(narrowed.status, 0, narrowed.stdout + narrowed.stderr)
	assert.match(narrowed.stdout, /scanned 1 enum\(s\): 0 error\(s\), 0 warning\(s\)/)

	assert.equal(authSeen.length, 3)
	assert.ok(authSeen.every((value) => value === "Bearer test-token"))
})

test("changed-files-only is ignored with a warning on non-pull-request events", async (t) => {
	const workspace = tempDir("codepact-action-push-")
	t.after(() => fs.rmSync(workspace, { recursive: true, force: true }))
	for (const [file, name] of [["left.rs", "LeftError"], ["right.rs", "RightError"]]) {
		fs.writeFileSync(
			path.join(workspace, file),
			["#[contracterror]", "pub enum " + name + " {", "    Shared = 100,", "}"].join("\n"),
		)
	}

	const result = await runAction(
		{
			INPUT_PATHS: ".",
			"INPUT_CHANGED-FILES-ONLY": "true",
			GITHUB_EVENT_NAME: "push",
			GITHUB_EVENT_PATH: path.join(workspace, "missing-event.json"),
		},
		workspace,
	)
	assert.equal(result.status, 1, result.stdout + result.stderr)
	assert.match(
		result.stdout,
		/::warning title=Codepact::Input "changed-files-only" was ignored because event "push" is not a pull request\./,
	)
	assert.match(result.stdout, /scanned 2 enum\(s\): 1 error\(s\), 0 warning\(s\)/)
})
