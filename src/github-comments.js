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
		return null
	}
}

function apiRequest(method, url, token, body) {
	const args = ["-sS", "-X", method, "-H", "Accept: application/vnd.github+json", "-H", "Authorization: Bearer " + token, "-H", "X-GitHub-Api-Version: 2022-11-28"]
	if (body !== undefined) args.push("-H", "Content-Type: application/json", "--data-binary", JSON.stringify(body))
	args.push(url)
	const result = spawnSync("curl", args, { encoding: "utf8", timeout: 30000 })
	if (result.status !== 0) throw new Error((result.stderr || "curl request failed").trim())
	try {
		return result.stdout ? JSON.parse(result.stdout) : null
	} catch (error) {
		throw new Error("GitHub API returned invalid JSON")
	}
}

function postStickyComment(markdown, env) {
	const token = env.INPUT_GITHUB_TOKEN || env["INPUT_GITHUB-TOKEN"] || env.GITHUB_TOKEN
	if (!token) return { posted: false, reason: "no GitHub token" }
	const number = eventPullRequestNumber(env)
	const repository = env.GITHUB_REPOSITORY
	if (!number || !repository) return { posted: false, reason: "not a pull request" }

	const api = env.GITHUB_API_URL || "https://api.github.com"
	const commentsUrl = api + "/repos/" + repository + "/issues/" + number + "/comments"
	const comments = apiRequest("GET", commentsUrl + "?per_page=100", token)
	if (!Array.isArray(comments)) throw new Error("GitHub API did not return comments")
	const existing = comments.find((comment) => typeof comment.body === "string" && comment.body.includes(MARKER))
	const body = MARKER + "\n" + markdown

	if (existing) {
		apiRequest("PATCH", api + "/repos/" + repository + "/issues/comments/" + existing.id, token, { body })
	} else {
		apiRequest("POST", commentsUrl, token, { body })
	}
	return { posted: true }
}

module.exports = { MARKER, postStickyComment }
