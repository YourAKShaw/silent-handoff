# Notes for AI coding agents

- Read [CONTRIBUTING.md](CONTRIBUTING.md) first. It defines the branch names, the commit contract and the review rules.
- The human maintainer is the author and committer of every commit. Do not change `user.name`, `user.email`, `--author` or `GIT_*` identity variables.
- Every commit header carries one gitmoji shortcode after the colon, for example `fix(input): :bug: reject times without a zone`.
- Credit agent work with exactly one trailer, last, byte for byte: `Co-Authored-By: Claude Code <noreply@anthropic.com>`.
- Never merge, approve or push to `main`. Open a pull request and leave the merge to the maintainer.
- Fixtures in this repository are synthetic. Never add real lead, client or patient data.
