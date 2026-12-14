---
title: "MCP vs CLI for AI Agents: Why I Switched to the CLI"
description: "I swapped MCP servers for the gh, Snyk and JFrog CLIs in my agent workflow. What got better, the secrets argument I got wrong, and when MCP still wins."
date: "2026-12-14"
tags: ["claude", "agents", "developer-tools", "llm", "ai"]
image: "../../assets/blog/mcp-vs-cli-for-ai-agents/mcp-vs-cli-ai-agents.png"
draft: false
---

Two months ago my AI setup looked like most people's. I had MCP servers for GitHub, Jira and Confluence, and I ran a good part of my day through Claude: read the ticket, find the code, make the change, open the PR, update the page.

Now most of that runs through command-line tools. `gh` for GitHub, the Snyk CLI for fixing vulnerabilities, and the JFrog CLI (`jf`) for Artifactory and Xray. On the data side it's `kubectl`, `psql` and `docker`, which is where I spend my time when a Postgres change data capture (CDC) pipeline stops replicating.

I also told myself the CLI was safer because my secrets stay in my environment.

That part turned out to be wrong. It's the section I'd most like you to read.

![MCP vs CLI for AI agents: a CLI terminal on one side, a web of MCP servers on the other](../../assets/blog/mcp-vs-cli-for-ai-agents/mcp-vs-cli-ai-agents.png)

---

## What changed when I moved to the CLI

### I got my context budget back

Every MCP tool definition loads into the model's context before you type anything. In Anthropic's November 2025 example, five servers loaded 58 tools and about 55,000 tokens of definitions. A Scalekit benchmark from March 2026 ran the same read-only GitHub tasks both ways: `gh` used 4 to 32 times fewer tokens, and 7 of 25 MCP runs failed on connection timeouts.

`gh` costs me nothing until the agent runs it. That matters for more than the bill, because a crowded context window gives worse answers, as I wrote in [how Claude works](/blog/how-claude-works-architecture/).

<div class="callout callout-info">To be fair to MCP, this gap is closing. Claude Code now loads MCP tool definitions on demand through tool search, which cut one Anthropic setup from about 77,000 tokens to 8,700.</div>

### The model already knows these tools

I've never had to explain `gh pr checks --watch` or `snyk test --json` to Claude. It has seen them in public code thousands of times. With MCP, it reads a tool description someone wrote last month and guesses how the parameters fit.

The same goes for the data tools. When a CDC connector stalls, the agent goes straight to `kubectl exec` into the pod and a `psql` query on the replication slots, with nothing to explain.

The JFrog CLI is less common, so I keep a short cheat sheet of my `jf` commands in a project instruction file.

### Pipes keep the noise out

A Snyk scan of a real project returns a wall of JSON. Through MCP, all of it lands in the model's context. Through the shell, the agent filters it first:

```bash
snyk test --severity-threshold=high --json \
  | jq -r '.vulnerabilities[] | "\(.packageName)@\(.version) -> \(.fixedIn[0] // "no fix")"' \
  | sort -u
```

The model sees a short list of packages and their fixed versions, not the whole report.

---

## One task, both ways

An Airflow repo pulls its packages through Artifactory, a scan flags high-severity vulnerabilities, and the fix has to land as a PR with a clean re-scan.

With my old MCP setup, the agent chained five or six GitHub tool calls, each dropping JSON into the context, and I pasted scan results in by hand.

With the CLI, it's one loop:

```bash
# 1. High-severity findings, filtered with the jq line above
snyk test --file=requirements.txt --package-manager=pip --severity-threshold=high --json

# 2. Cross-check with JFrog Xray and our curation policy
jf audit --sca --fixable-only --min-severity=High
jf curation-audit

# 3. The agent bumps the pins, then both scanners check again
snyk test --file=requirements.txt --package-manager=pip --severity-threshold=high
jf audit --sca --min-severity=High

# 4. Branch, PR, and wait for CI
git switch -c fix/high-severity-deps
git commit -am "fix: bump dependencies flagged by Snyk and Xray"
gh pr create --title "Fix high-severity dependency findings" --body-file /tmp/pr-body.md
gh pr checks --watch
```

Two scanners check the agent's fix before I review it. The loop lives in a skill, a pattern I covered in [Claude Agent Skills](/blog/claude-agent-skills/).

---

## The secrets argument I got wrong

My reasoning was that with a CLI, the token never leaves my machine, so it must be safer. But if the agent has my shell, it has my environment. `gh` reads `GH_TOKEN` before any stored login. The JFrog CLI keeps its access token under `~/.jfrog`, and that file is only encrypted if you set `JFROG_CLI_ENCRYPTION_KEY` before you first save the config. Anything that can run `env` or `gh auth token` can read my token.

The agent doesn't have to be malicious for this to go wrong. It only has to read something malicious.

That has already happened. In May 2025, Invariant Labs showed a malicious public issue hijacking an agent that used the GitHub MCP server. The agent followed hidden instructions in the issue and posted data from the user's private repos into a public PR. No server bug was involved.

A CLI agent holding a broad token is exposed the same way. Simon Willison calls this the lethal trifecta: private data, untrusted content, and a way to send data out. With public issues to read, my token, and `gh` and `curl`, my setup had all three.

Remote MCP genuinely helps here. The current MCP spec says HTTP servers should use OAuth 2.1, with tokens bound to that one server. The token never sits in a shell the agent can read.

A local MCP server over stdio doesn't give you that. The spec says those servers should take credentials from the environment, the same one the agent can read. So the question I ask now is where the credential lives and what the agent can do with it.

![Where the credential lives with a CLI, a local MCP server and a remote MCP server](/diagrams/mcp-vs-cli-credential-location.svg)

---

## How I lock down CLI tokens now

I still use the CLI. I just stopped treating my laptop shell as a safe place for broad tokens.

Each token is scoped to the job. The GitHub token covers only the repos the agent needs and expires soon. For JFrog, `jf atc --expiry=3600` gives me a token that lasts an hour.

Tokens aren't the only risk. The shell that runs `psql` can also run `DROP DATABASE`, and `kubectl` deletes as easily as it reads. So agents start read-only: a read-only database role and a Kubernetes context limited to get, list and logs.

The agent runs in a devcontainer with only the repo and its own tokens, and Claude Code's permission rules block `gh auth token`, `.env` files and `~/.jfrog`. Anything that pushes, publishes or posts waits for my approval.

<div class="callout callout-danger">If your agent reads untrusted content and holds a token that can write, break one leg of the trifecta. Use a read-only token, cut network access, or require a human approval before anything leaves the machine.</div>

---

## One question decides it

My rule now is one question per operation: am I asking the agent to run a deterministic action, or to reason over structured results?

Actions go on the CLI. Commits, PRs, builds and `terraform apply` run often, under my own login. Context goes through MCP. Jira acceptance criteria, a Confluence page or a Figma frame is data I want landing in the agent's reasoning, often with per-user access and an audit trail behind it.

That's where MCP still earns its place in my week: Jira, Confluence and docs search like Microsoft Learn. With no shell at all, like Claude on a phone, it's the only option.

The catch is that the answer is per operation, not per tool:

| Tool | CLI for | MCP for |
| --- | --- | --- |
| GitHub | Commits, PRs, merges | Pulling a diff into context when nothing else can reach it |
| PostgreSQL | Versioned migrations | Read-only schema and query exploration |
| Snyk, JFrog Xray | Scans in CI and my fix loop | Findings for teammates without a terminal |
| Jira, Confluence, Figma | Rarely | Reading tickets, pages and designs |
| npm, pip, builds, Terraform | Everything | Little to gain |
| Shared SaaS (Salesforce, PagerDuty) | Scripts under one login | Per-user scopes and audit |

Scanners are where I bend the rule. Findings are structured results to reason over, which points to MCP. But `snyk test --json` piped through `jq` puts the same findings in context for far fewer tokens, so mine stay on the CLI.

---

## Before you build your own MCP server

Ask why first. Wrapping one internal API for one user, or building one because everyone else did, are weak reasons. A direct API call ships faster.

It's worth building when at least one of these is true:

- **Many users:** the agent acts for different people, each with their own scopes.
- **Audit:** every tool call has to be logged and traced to a person.
- **Several systems:** the agent coordinates three or more systems with different auth.

If you do build one, keep it small. Group tools by task, not by service, and write descriptions that say what the tool is for and when not to use it. A February 2026 study of 856 tools across 103 MCP servers found 97% of descriptions had at least one quality problem. Put human approval on anything irreversible, and give write tools idempotency keys, because agents retry.

And run every tool as the person who asked, not a shared account. Exchange their token for one scoped to that tool (OAuth token exchange, RFC 8693), so each call carries their permissions and their name in the audit log.

---

## What I'd tell my team

For engineers working in a terminal, the CLI is the better default for actions today. It's cheaper on context, the model knows it, and it's what you run in CI anyway.

I'd stop calling it the secure option, though. A CLI agent is only as safe as the tokens in its shell, so scope them, sandbox the agent and keep writes behind review.

---

## References

- [Introducing advanced tool use](https://www.anthropic.com/engineering/advanced-tool-use): Anthropic on tool search and the token cost of MCP tool definitions
- [Code execution with MCP](https://www.anthropic.com/engineering/code-execution-with-mcp): Anthropic's five-server, 58-tool example
- [MCP vs CLI benchmark](https://scalekit.com/blog/mcp-vs-cli-use): Scalekit's read-only GitHub tasks run both ways
- [MCP Tool Descriptions Are Smelly](https://arxiv.org/abs/2602.14878): the study of 856 tool descriptions across 103 MCP servers
- [GitHub MCP exploited](https://invariantlabs.ai/blog/mcp-github-vulnerability): Invariant Labs on the malicious issue that leaked private repo data
- [The lethal trifecta](https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/): Simon Willison on private data, untrusted content and a way out
- [MCP authorization spec](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization): OAuth 2.1 for HTTP servers, environment credentials for stdio
- [gh environment variables](https://cli.github.com/manual/gh_help_environment) and [JFrog CLI environment variables](https://docs.jfrog.com/integrations/docs/jfrog-cli-environment-variables): where each CLI reads its token
- [Create access tokens with JFrog CLI](https://docs.jfrog.com/integrations/docs/jf-access-token-create): short-lived tokens with `jf atc`

---

*If you're setting this up for a repo, start with [making your repo AI-ready](/blog/make-your-repo-ai-ready/). And if your sessions get long, [subagents](/blog/claude-code-subagents/) keep CLI output from piling up in one context.*
