---
title: "MCP vs CLI for AI Agents: Why I Switched to the CLI"
description: "I swapped MCP servers for the gh, Snyk and JFrog CLIs in my agent workflow. What got better, the secrets argument I got wrong, and when MCP still wins."
date: "2026-12-14"
tags: ["claude", "agents", "developer-tools", "llm", "ai"]
image: "../../assets/blog/mcp-vs-cli-for-ai-agents/mcp-vs-cli-ai-agents.png"
draft: false
---

Earlier this year I leaned on MCP servers for GitHub, Jira and Confluence, and I ran a good part of my day through Claude: read the ticket, find the code, make the change, open the PR, update the page.

Now the CLI is my default. About 92% of my agent's tool calls go to the shell: `gh` for GitHub, the Snyk CLI for fixing vulnerabilities, and the JFrog CLI (`jf`) for Artifactory and Xray. On the data side it's `kubectl`, `psql` and `docker`, which is where I spend my time when a Postgres change data capture (CDC) pipeline stops replicating. MCP stayed for a few reads, like Jira tickets and Confluence pages.

I also told myself the CLI was safer because my secrets stay in my environment.

That part turned out to be wrong. It's the section I'd most like you to read.

![MCP vs CLI for AI agents: a CLI terminal on one side, a web of MCP servers on the other](../../assets/blog/mcp-vs-cli-for-ai-agents/mcp-vs-cli-ai-agents.png)

---

## What changed when the CLI became my default

### It works when the server doesn't

Recently my GitHub MCP server failed to connect with an auth error, while `gh` kept working with the login I already had. Scalekit saw the same pattern in a March 2026 benchmark: across five read-only GitHub tasks with Claude Sonnet 4, 7 of 25 MCP runs failed on connection timeouts and every CLI run finished. That's one configuration, not a verdict on MCP, but a tool the agent can't reach is no use.

### Pipes and scripts come free

A Snyk scan of a real project returns a wall of JSON. With my old MCP setup, the whole result landed in the model's context. MCP doesn't have to work that way: a server can return filtered results, and Anthropic's code execution approach filters tool output in code before the model sees it.

The shell just gives me that filtering with tools I already use:

```bash
snyk test --severity-threshold=high --json \
  | jq -r '.vulnerabilities[] | "\(.packageName)@\(.version) -> \(.fixedIn[0] // "no fix")"' \
  | sort -u
```

The model sees a short list of packages and fixed versions.

### The same commands run in CI

The commands the agent runs are the ones my pipelines run. A loop that works in my terminal moves into CI with little change, and I can review the agent's work because I know these tools.

In my sessions, Claude usually runs common `gh`, `snyk`, `kubectl` and `psql` commands without extra guidance. When a CDC connector stalls, it goes straight to `kubectl exec` into the pod and a `psql` query on the replication slots. The JFrog CLI is less common, so I keep a short cheat sheet of my `jf` commands in a project instruction file.

### Tokens matter less than I expected

I expected context to be the big win. An upfront MCP setup does cost a lot: in Anthropic's November 2025 example, five servers loaded 58 tools and about 55,000 tokens of definitions, and in Scalekit's test `gh` used 4 to 32 times fewer tokens. A crowded [context window](/blog/how-claude-works-architecture/) gives worse answers. But Claude Code now loads MCP tools on demand through tool search, and my own numbers below show how much that closes the gap.

---

## My dependency-fix workflow

An Airflow repo pulls its packages through Artifactory, a scan flags high-severity vulnerabilities, and the fix has to land as a PR with a clean re-scan and passing tests.

With my old MCP setup, I pasted scan results in by hand, a gap in my integration rather than in MCP. With the CLI, the agent runs the whole loop:

```bash
set -uo pipefail   # no -e: scanners exit non-zero when they find issues

# 1. Branch first, so every change lands on it
git switch -c fix/high-severity-deps

# 2. Install the current pins in a clean venv. Snyk reads the installed packages
python -m venv /tmp/depcheck && . /tmp/depcheck/bin/activate
pip install -r requirements.txt

# 3. Find high-severity issues. Snyk exits 1 when it finds any, so record it and carry on
snyk test --file=requirements.txt --package-manager=pip \
  --severity-threshold=high --json > /tmp/snyk.json
echo "snyk exit: $?"   # 0 clean, 1 issues found, 2 or 3 the scan itself failed
jq -r '.vulnerabilities[] | "\(.packageName)@\(.version) -> \(.fixedIn[0] // "no fix")"' \
  /tmp/snyk.json | sort -u

# 4. Cross-check with JFrog Xray and our curation policy
jf audit --sca --fixable-only --min-severity=High
jf curation-audit

# 5. The agent bumps the pins in requirements.txt. Then check they still
#    resolve together and the DAGs still load
pip install -r requirements.txt && pip check
pytest tests/

# 6. Re-scan. Both should now come back clean
snyk test --file=requirements.txt --package-manager=pip --severity-threshold=high
jf audit --sca --min-severity=High

# 7. Commit only the file we meant to change, publish the branch, open the PR
git add requirements.txt
git commit -m "fix: bump dependencies flagged by Snyk and Xray"
git push -u origin fix/high-severity-deps
{ echo "Bumps dependencies flagged by Snyk and Xray."; echo;
  jq -r '.vulnerabilities[] | "- \(.packageName)@\(.version): \(.title)"' /tmp/snyk.json | sort -u
} > /tmp/pr-body.md
gh pr create --title "Fix high-severity dependency findings" --body-file /tmp/pr-body.md
gh pr checks --watch
```

Snyk exits 1 when it finds vulnerabilities, so `set -e` would stop the loop at the first scan, and piping it into `jq` hides that exit code. And a clean scan doesn't mean Airflow still works, so the pins get tested before anything is pushed.

The loop lives in a skill, a pattern I covered in [Claude Agent Skills](/blog/claude-agent-skills/).

---

## The secrets argument I got wrong

My reasoning was that with a CLI, the token never leaves my machine, so it must be safer. But if the agent has my shell, it has my environment. `gh` reads `GH_TOKEN` before any stored login. The JFrog CLI keeps its access token under `~/.jfrog`, and that file is only encrypted if you set `JFROG_CLI_ENCRYPTION_KEY` before you first save the config. Anything that can run `env` or `gh auth token` can read my token.

The agent doesn't have to be malicious. It only has to read something malicious.

That has already happened. In May 2025, Invariant Labs showed a malicious public issue hijacking an agent that used the GitHub MCP server, which then posted data from private repos into a public PR. No server bug was involved.

A CLI agent holding a broad token is exposed the same way. Simon Willison calls this the lethal trifecta: private data, untrusted content, and a way to send data out. With public issues to read, my token, and `gh` and `curl`, my setup had all three.

MCP doesn't settle this by itself either. A local stdio server takes credentials from its own environment, which may or may not be the agent's shell. A host can start it as a separate process with credentials the agent never touches. A remote server keeps the service's credentials on its side, but the client still holds an MCP access token. The spec describes how a client gets authorized. It doesn't isolate your processes.

So the question I ask now is which credentials and capabilities the agent's execution environment can reach.

![Where the credential lives with a CLI, a local MCP server and a remote MCP server](/diagrams/mcp-vs-cli-credential-location.svg)

---

## How I lock down CLI tokens now

Each token is scoped to the job. The GitHub token covers only the repos the agent needs and expires soon. For JFrog, `jf atc --expiry=3600` gives me a token that lasts an hour.

Tokens aren't the only risk. The shell that runs `psql` can also run `DROP DATABASE`, and `kubectl` deletes as easily as it reads. So agents start read-only: a read-only database role and a Kubernetes context limited to get, list and logs.

The agent runs in a devcontainer with only the repo and its own tokens, and Claude Code's permission rules block `gh auth token`, `.env` files and `~/.jfrog`. Anything that pushes, publishes or posts waits for my approval.

<div class="callout callout-danger">Read-only credentials limit the damage an agent can do to the source system. They don't stop data from leaving. If the agent can still make an outbound request, private data can go with it. Preventing that takes control over outbound destinations and a review of any sensitive data before it leaves.</div>

---

## What my own logs say

I counted tool calls in the Claude Code session logs on my work laptop. The logs only go back to September, and a grep over them is approximate:

| Month (2026) | Shell calls | MCP calls |
| --- | --- | --- |
| September | 256 | 0 |
| October | 1,468 | 30 |
| November | 1,708 | 252 |
| December (to the 14th) | 1,980 | 196 |

That's about 5,400 shell calls to 480 MCP calls, roughly 92% shell. MCP isn't dropping. It holds steady while shell use grows, which looks less like a clean switch and more like the CLI for most of the work and MCP for a few context reads.

Tokens are the smaller point. With 190 MCP tools available, on-demand loading keeps their definitions to about 5,100 tokens, plus 2,800 for server instructions, out of a 200,000-token window. What matters more is what stays in context, because it gets re-read every turn: about 96% of the roughly 1.38 billion tokens I've used since mid-September were cache reads.

---

## How I choose now

I default to an existing CLI when the agent has a terminal environment I control and the workflow benefits from scripts, pipes and reuse in CI. I use MCP when shared integrations, client compatibility or centrally managed access justify it.

That's why MCP still earns its place in my week for Jira, Confluence and docs search like Microsoft Learn, and in clients with no shell at all.

The answer can differ by operation within one tool:

| Tool | CLI for | MCP for |
| --- | --- | --- |
| GitHub | Commits, PRs, merges in my terminal | Clients with no shell |
| PostgreSQL | Versioned migrations | Shared, read-only schema exploration |
| Snyk, JFrog Xray | Scans in CI and my fix loop | Findings for teammates without a terminal |
| Jira, Confluence, Figma | Rarely | Reading tickets, pages and designs |
| npm, pip, Terraform | Installs, builds and plans in my terminal and CI | Centrally managed access, if a team needs it |
| Shared SaaS (Salesforce, PagerDuty) | Scripts under one login | Per-user scopes and audit |

---

## Before you build your own MCP server

Ask why first. Wrapping one internal API for one user, or building one because everyone else did, are weak reasons. A direct API call ships faster.

It earns its keep when many people need the same integration with their own access, or every call has to be traced to a person. Keep it small and put human approval on anything irreversible. For per-user access, OAuth token exchange (RFC 8693) is one pattern, and a post of its own.

---

## What I'd tell my team

With a terminal I control, the CLI fits my engineering workflow better. It's been more reliable in my setup, it pipes and scripts, Claude handles it well, and it's what we run in CI anyway.

I'd stop calling it the secure option, though. Switching made me look hard at credential boundaries, and that turned out to be the more useful lesson. Scope the tokens, sandbox the agent, control where data can go and keep writes behind review.

---

## References

- [Introducing advanced tool use](https://www.anthropic.com/engineering/advanced-tool-use): Anthropic on tool search and the token cost of MCP tool definitions
- [Code execution with MCP](https://www.anthropic.com/engineering/code-execution-with-mcp): Anthropic's five-server, 58-tool example and filtering tool output in code
- [MCP vs CLI benchmark](https://scalekit.com/blog/mcp-vs-cli-use): Scalekit's five read-only GitHub tasks run both ways
- [snyk test exit codes](https://docs.snyk.io/developer-tools/snyk-cli/commands/test#exit-codes): 0 clean, 1 vulnerabilities found, 2 and 3 failures
- [GitHub MCP exploited](https://invariantlabs.ai/blog/mcp-github-vulnerability): Invariant Labs on the malicious issue that leaked private repo data
- [The lethal trifecta](https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/): Simon Willison on private data, untrusted content and a way out
- [MCP authorization spec](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization): OAuth 2.1 for HTTP servers, environment credentials for stdio
- [gh environment variables](https://cli.github.com/manual/gh_help_environment) and [JFrog CLI environment variables](https://docs.jfrog.com/integrations/docs/jfrog-cli-environment-variables): where each CLI reads its token
- [Create access tokens with JFrog CLI](https://docs.jfrog.com/integrations/docs/jf-access-token-create): short-lived tokens with `jf atc`

---

*If you're setting this up for a repo, start with [making your repo AI-ready](/blog/make-your-repo-ai-ready/). And if your sessions get long, [subagents](/blog/claude-code-subagents/) keep CLI output from piling up in one context.*
