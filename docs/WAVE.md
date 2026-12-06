# Stellar Wave status and application checklist

## Current status

This repository is **not enrolled** in the Stellar Wave program. It is prepared
for a future round, but no application has been approved, and no Wave points or
rewards are attached to work done here.

The `wave` label means "candidate issue for a future Stellar Wave round". It is
not the official `Stellar Wave` label. The official label is applied by the
Drips bot only after a repository is approved.

An issue is officially part of a Wave when all of these are true:

- the repository appears in the Stellar Wave project list;
- the issue carries the `Stellar Wave` label;
- the Drips bot has posted an application or acceptance comment with a
  `wave:application-id`.

Until then, a comment such as "please assign me" is a normal GitHub comment.
It is not a program application, it creates no reward, and it sets no deadline.

## How the official flow works

1. The maintainer submits the repository in the Drips app.
2. Drips reviews the repository and its open issues.
3. Once approved, the Drips bot labels the selected issues `Stellar Wave`.
4. A contributor applies from the Drips app. The bot posts a comment containing
   the application ID.
5. The maintainer accepts or rejects the application in the Drips dashboard.
6. If accepted, the bot posts the acceptance and the due date, and the issue is
   assigned to the contributor.
7. The contributor opens a pull request before the deadline.
8. After review and merge, a Wave moderator marks the issue complete and the
   points are recorded.

## Checklist before the next application

- [ ] README states the project status, install steps and verification command.
- [ ] At least 10 open issues have a clear scope, acceptance criteria and a
      verification command.
- [ ] Each issue is reproducible from a clean clone.
- [ ] CI is green on `main` and on a test pull request.
- [ ] `CONTRIBUTING.md` explains branch naming, test commands and review
      expectations.
- [ ] `SECURITY.md` gives a private reporting route.
- [ ] `LICENSE` is present and correct.
- [ ] Labels are tidy: `wave` for candidates, plus `good first issue` and
      `help wanted`.
- [ ] The maintainer can review and merge inside the Wave window.
- [ ] No contributor pull request is sitting unreviewed.
- [ ] The repository name does not collide with an approved project, or the
      README says clearly that it is a different project.

## Submitting the application

Use the Stellar Wave site linked below. An organization may apply with up to
five repositories. Only approved repositories can award points.

## Assigning work on GitHub

Application and assignment are different things:

- **Application** is a Wave action, recorded by the Drips bot.
- **Assignment** is the GitHub assignee field on an issue.

To assign an issue:

- Web: open the issue, click **Assignees**, choose a user, then click outside
  the menu.
- CLI: `gh issue edit <number> --add-assignee <login>`.

You can assign people who have commented on the issue, collaborators, and
organization members with read access. An issue can have up to 10 assignees.

Recommended convention while this repository is not enrolled:

1. The contributor comments on the issue and states what they plan to change.
2. The maintainer replies with the scope and asks for a pull request.
3. The maintainer assigns the issue to that contributor once the scope is
   agreed.
4. If no pull request arrives in the agreed window, unassign the issue so
   someone else can take it.

## Links

- Program: https://www.drips.network/wave/stellar
- Contributor and maintainer docs: https://docs.drips.network/wave
