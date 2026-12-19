# Contributing to silent-handoff

Thank you for helping. This project follows an issue-first workflow so that every change can be traced from the issue to its branch, commits and pull request.

## Workflow

1. **Open or pick an issue.** Search existing issues first, then use the matching [issue form](https://github.com/YourAKShaw/silent-handoff/issues/new/choose). Every change needs an issue, except trivial edits such as typo fixes, which must say so in the pull request.
2. **Create a branch** from `main`, named `<github-login>/<type>/<issue-number>-<short-description>`, for example `octocat/feat/42-token-refresh`. `<type>` is one of `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci` or `chore`.
3. **Commit in small steps** using [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/). See [Commit messages](#commit-messages).
4. **Open a pull request** against `main` using the pull request template. Include `Closes #<issue>`, the commands you ran with their results, and anything you could not verify.
5. **Review and merge.** A maintainer reviews every pull request and is the only one who merges it.

## Commit messages

Every commit fills every field: type, scope, one gitmoji shortcode after the colon, a 10–50 character imperative subject, a short body that says why, an explicit breaking declaration, and real references only.

```text
feat(reconcile): :sparkles: flag destination records with no source

A CRM record with no matching form submission was silently ignored.
Report it as "unexpected" so manual entries and test data stand out.

Breaking: none
Refs: #42
Co-Authored-By: Claude Code <noreply@anthropic.com>
```

- Use one gitmoji shortcode, after the colon so the header still parses: `:sparkles:` feat, `:bug:` fix, `:memo:` docs, `:recycle:` refactor, `:white_check_mark:` test, `:package:` build, `:construction_worker:` ci, `:wrench:` configuration.
- Non-breaking changes carry the exact line `Breaking: none`.
- Breaking changes put `!` before the colon and add `BREAKING-CHANGE: <what breaks>; <how to migrate>` (with a hyphen, so git can parse the trailer block).
- Omit `Refs:` when no issue exists. Never invent an issue number.
- When an AI agent writes or substantially shapes a commit, the human stays author and committer, and the agent is credited with this exact trailer, last:

  ```text
  Co-Authored-By: Claude Code <noreply@anthropic.com>
  ```

## Development setup

You need Node.js 22.18 or newer (the version in `.nvmrc` is what CI uses).

```sh
npm ci
npm run check
```

## Changing scope mid-task

If the work changes while it is in progress, record it on the issue:

- A clarification of something already in the acceptance criteria: add a comment.
- New or changed acceptance criteria for the same goal: edit the issue and add a comment that quotes the change.
- A different goal that could ship or be reverted on its own: open a new issue and a new branch.

## Conduct and security

Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md). Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## License

By contributing, you agree that your contributions are licensed under the project's [MIT license](LICENSE).
