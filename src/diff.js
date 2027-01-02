/**
 * Pull request change detection for the `changed-files-only` input.
 *
 * The changed-file list comes from the pull request event payload and the
 * GitHub REST API's pull request files endpoint. It never guesses changes from
 * the local `git diff`, so stale checkouts and merge-commit layouts do not
 * change which files are scanned.
 */

const fs = require("node:fs")
const path = require("node:path")

const PULL_REQUEST_EVENTS = new Set(["pull_request", "pull_request_target"])
const API_PAGE_SIZE = 100
const MAX_PAGES = 100

function isPullRequestEvent(eventName) {
	return PULL_REQUEST_EVENTS.has(eventName)
}

function readEventPayload(env) {
	const eventPath = env.GITHUB_EVENT_PATH
	if (!eventPath) {
		throw new Error("GITHUB_EVENT_PATH is not set; cannot read the pull request event payload.")
	}

	let contents
	try {
		contents = fs.readFileSync(eventPath, "utf8")
	} catch (error) {
		throw new Error('Could not read GitHub event payload "' + eventPath + '": ' + error.message)
	}

	try {
		return JSON.parse(contents)
	} catch (error) {
		throw new Error('Could not parse GitHub event payload "' + eventPath + '": ' + error.message)
	}
}

function pullRequestContext(env, payload) {
	const pullRequest = payload && payload.pull_request
	const rawNumber = (pullRequest && pullRequest.number) || (payload && payload.number)
	const number = Number(rawNumber)
	const fullName =
		(payload && payload.repository && payload.repository.full_name) ||
		env.GITHUB_REPOSITORY ||
		""
	const [owner, repo] = fullName.split("/")

	if (!owner || !repo || !Number.isInteger(number) || number <= 0) {
		throw new Error(
			"The pull request event payload does not identify a repository and pull request number.",
		)
	}

	return { owner, repo, number }
}

/** Drop deleted entries, deduplicate, and sort repository-relative paths. */
function selectChangedFiles(files) {
	const selected = new Set()
	for (const entry of files) {
		if (!entry || typeof entry !== "object") continue
		if (entry.status === "removed") continue
		if (typeof entry.filename !== "string") continue
		const filename = entry.filename.trim()
		if (filename === "") continue
		selected.add(filename)
	}
	return [...selected].sort()
}

async function fetchPullRequestFiles({ owner, repo, number, token, apiUrl, fetchImpl }) {
	const base = (apiUrl || "https://api.github.com").replace(/\/+$/, "")
	const files = []

	for (let page = 1; ; page++) {
		if (page > MAX_PAGES) {
			throw new Error("Could not fetch changed files for pull request #" + number + ": too many pages.")
		}
		const url =
			base +
			"/repos/" +
			encodeURIComponent(owner) +
			"/" +
			encodeURIComponent(repo) +
			"/pulls/" +
			number +
			"/files?per_page=" +
			API_PAGE_SIZE +
			"&page=" +
			page
		const headers = {
			Accept: "application/vnd.github+json",
			"X-GitHub-Api-Version": "2022-11-28",
			"User-Agent": "codepact-action",
		}
		if (token) headers.Authorization = "Bearer " + token

		let response
		try {
			response = await fetchImpl(url, { headers })
		} catch (error) {
			throw new Error(
				"Could not fetch changed files for pull request #" + number + ": " + error.message,
			)
		}

		if (!response.ok) {
			let detail = ""
			try {
				detail = (await response.text()).replace(/\s+/g, " ").trim().slice(0, 200)
			} catch (error) {
				detail = ""
			}
			throw new Error(
				"GitHub API returned " +
					response.status +
					" while listing changed files for pull request #" +
					number +
					(detail ? ": " + detail : ""),
			)
		}

		let pageFiles
		try {
			pageFiles = await response.json()
		} catch (error) {
			throw new Error(
				"GitHub API returned an invalid changed-files response for pull request #" +
					number +
					": " +
					error.message,
			)
		}
		if (!Array.isArray(pageFiles)) {
			throw new Error(
				"GitHub API returned an invalid changed-files response for pull request #" + number + ".",
			)
		}

		files.push(...pageFiles)
		if (pageFiles.length < API_PAGE_SIZE) break
	}

	return files
}

/**
 * Resolve the changed-file list for the triggering event.
 *
 * Returns `{ applicable: false, eventName, files: [] }` for non-pull-request
 * events so the caller can warn and fall back to the configured paths.
 * Pull request events throw if the payload or API request is unusable.
 */
async function resolveChangedFiles(env, token, fetchImpl = globalThis.fetch) {
	const eventName = env.GITHUB_EVENT_NAME || ""
	if (!isPullRequestEvent(eventName)) {
		return { applicable: false, eventName, files: [] }
	}

	const payload = readEventPayload(env)
	const context = pullRequestContext(env, payload)
	const authToken = token || env.GITHUB_TOKEN || ""
	if (!authToken) {
		throw new Error(
			'Input "github-token" (or GITHUB_TOKEN) is required when "changed-files-only" is enabled.',
		)
	}

	const entries = await fetchPullRequestFiles({
		...context,
		token: authToken,
		apiUrl: env.GITHUB_API_URL || "https://api.github.com",
		fetchImpl,
	})

	return { applicable: true, eventName, ...context, files: selectChangedFiles(entries) }
}

function isInside(directory, candidate) {
	const relative = path.relative(directory, candidate)
	return relative === "" || (!relative.startsWith(".." + path.sep) && relative !== ".." && !path.isAbsolute(relative))
}

/** Whether a resolved file is covered by the expanded configured scan paths. */
function matchesScanTargets(file, targets) {
	const candidate = path.resolve(file)
	return targets.some((target) => {
		const resolved = path.resolve(target)
		return candidate === resolved || isInside(resolved, candidate)
	})
}

module.exports = {
	isPullRequestEvent,
	readEventPayload,
	pullRequestContext,
	selectChangedFiles,
	fetchPullRequestFiles,
	resolveChangedFiles,
	matchesScanTargets,
}
