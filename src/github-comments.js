const fs = require("node:fs")
const { spawnSync } = require("node:child_process")

const MARKER = "<!-- codepact-registry-comment -->"

function eventPullRequestNumber(env) {
	const eventPath = env.GITHUB_EVENT_PATH
	if (!eventPath) return null
	try {
		const event = JSON.parse(fs.readFileSync(eventPath, "utf8"))
		return event.pull_request && event.pull_request.number
			? event.pull_request.number
			: event.number || null
	} catch (error) {
		throw new Error("Could not read the pull_request event: " + error.message)
	}
}

async function apiRequest(method, url, token, body) {
	const headers = {
		Accept: "application/vnd.github+json",
		Authorization: "Bearer " + token,
		"X-GitHub-Api-Version": "2022-11-28",
	}
	if (body !== undefined) headers["Content-Type"] = "application/json"

	let response
	try {
		response = await fetch(url, {
			method,
			headers,
			...(body === undefined ? {} : { body: JSON.stringify(body) }),
		})
	} catch (error) {
		throw new Error("Could not reach the GitHub API: " + error.message)
	}

	let data
	try {
		data = await response.json()
	} catch (error) {
		throw new Error("GitHub API returned invalid JSON")
	}

	if (!response.ok) {
		const message = data && data.message ? data.message : response.statusText
		throw new Error("GitHub API request failed (" + response.status + "): " + message)
	}
	return data
}

async function postStickyComment(markdown, env) {
	if (env.GITHUB_EVENT_NAME !== "pull_request") {
		return { posted: false, reason: "not a pull_request event" }
	}

	const token = env.GITHUB_TOKEN || env.INPUT_GITHUB_TOKEN || env["INPUT_GITHUB-TOKEN"]
	if (!token) {
		throw new Error(
			"Codepact comment skipped: no GitHub token was provided. " +
				"Grant pull-requests: write and pass github-token.",
		)
	}

	const number = eventPullRequestNumber(env)
	const repository = env.GITHUB_REPOSITORY
	if (!number || !repository) {
		throw new Error("Codepact comment skipped: pull request details were unavailable.")
	}

	const api = env.GITHUB_API_URL || "https://api.github.com"
	const commentsUrl = api + "/repos/" + repository + "/issues/" + number + "/comments"
	let page = 1
	let existing = null

	while (existing === null) {
		const comments = await apiRequest(
			"GET",
			commentsUrl + "?per_page=100&page=" + page,
			token,
		)
		if (!Array.isArray(comments)) {
			throw new Error("GitHub API did not return a comments list")
		}
		existing = comments.find(
			(comment) => typeof comment.body === "string" && comment.body.includes(MARKER),
		)
		if (existing || comments.length < 100) break
		page++
	}

	const body = MARKER + "\n" + markdown
	if (existing) {
		await apiRequest(
			"PATCH",
			api + "/repos/" + repository + "/issues/comments/" + existing.id,
			token,
			{ body },
		)
	} else {
		await apiRequest("POST", commentsUrl, token, { body })
	}
	return { posted: true }
}

module.exports = { MARKER, postStickyComment }
