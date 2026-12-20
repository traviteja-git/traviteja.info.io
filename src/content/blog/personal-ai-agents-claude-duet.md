---
title: "Personal Agents Are Here. I Put One to Work."
description: "Meta, OpenAI, Google and Anthropic all shipped personal AI agents in December. I gave Claude Duet a week of real work on this blog. Here's how it went."
date: "2026-12-20"
tags: ["agents", "claude", "supabase", "github", "productivity"]
image: "../../assets/blog/personal-ai-agents-claude-duet/personal-ai-agents-claude-duet.png"
draft: true
---

<!-- REVIEW NOTES (remove before publishing)
- RAVI: the GitHub setup paragraph is a placeholder. How did you connect GitHub to Duet? I couldn't see that step in the chat.
- RAVI: did you do most of this from your phone? If so, say it after the "So I put one to work" paragraph. I left it out because I couldn't confirm it.
- The chat images are recreated from the chat text, word for word, not app screenshots.
- Industry facts rechecked Dec 20, 2026. Re-check before publishing, these products change weekly.
- Sitemap and reading-guide entries are left for the publish step.
-->

On December 11, I sent Claude Duet a short message asking for a like button and a comments section on this blog, running on Supabase's free tier.

That same month, personal AI agents went mainstream. OpenAI brought its Dots agents to ChatGPT Plus users worldwide on December 2. Meta took its Muse agent to the EU on December 7 and to India on December 16. Anthropic took Claude Duet out of research preview on December 10. Google launched a free personal Gemini agent on December 14 in the US, Canada, Australia and South Korea.

Four of the biggest AI companies shipped the same kind of product in two weeks.

So I put one to work. Between December 11 and 17, I merged 22 pull requests into this site, and I asked for every one of them in a chat with Claude Duet. Likes and comments, then claps. View counts from Google Analytics. A public stats page. A new blog post. A round of fixes for pages Google wasn't indexing.

This is what that week looked like: the setup, the work, the mistakes, and what I still did myself.

![A personal AI agent on a phone, connected to GitHub, a database, email and analytics while a developer works at a laptop](../../assets/blog/personal-ai-agents-claude-duet/personal-ai-agents-claude-duet.png)

---

## Every personal agent makes the same four promises

Read the launch posts side by side and they describe the same product:

- **You connect your apps.** Dots works with Google, Microsoft or iCloud mail and calendar. Gemini uses Gmail, Calendar, Drive and Photos with no separate sign-in.
- **It speaks up before you ask.** Gemini starts your day with a briefing from your inbox and calendar. My Duet sends me a morning brief too.
- **It keeps working after you close the app.** Muse runs long tasks in a cloud machine of its own.
- **It asks before it acts.** OpenAI says you approve every purchase. Gemini asks for a tap before it sends a message or buys anything.

The startups are here too. TechCrunch lists 24 agents that live in your text messages. One of them, Instinct, raised $1 billion in September while still in private beta.

As a data engineer, that list reads like an orchestration platform with a chat window on top. Connectors are the sources, the agent is the scheduler and you are the approval gate.

The launch posts tell you what these agents can do. They don't tell you what it's like to hand one a week of real work. Here's mine.

---

## Setup was a few connections, not a form

Duet runs as its own app on iOS and Android, and on claude.ai. Anthropic says it's included in the Pro, Max, Ultra and Team plans and shares your plan's usage limits. It isn't available in the EEA, the UK or Switzerland yet, even though Dots launched in all three.

Setup is a set of connections. You don't fill in a form. Claude asks for an app when a task needs it.

**Gmail.** The first thing Duet did was tell me my Gmail sign-in had lapsed, with a card to reconnect it. Mail feeds the morning brief. I didn't need it for the site work.

**GitHub.** <!-- RAVI: one or two lines on how you connected GitHub, and what you had to allow. --> Once it was connected, Claude cloned my repo, made changes on a branch and opened PRs. Nothing reached `main` without my merge.

**Supabase.** I asked for likes and comments and said I'd like to use Supabase. Claude built the code first. When I asked whether we still needed to set up Supabase, it said yes, and that if I connected Supabase it could run the database script itself. I connected it. A couple of minutes later:

![Chat excerpt: Claude asks whether to wake a paused Supabase project from June or create a new one in Mumbai](../../assets/blog/personal-ai-agents-claude-duet/chat-connecting-supabase.png)

It found a paused project from June, woke it up, applied two migrations and ran Supabase's security advisor. Then it handed me the two public values for my GitHub settings.

---

## Day 1: comments on a site with no database

My site is Astro on GitHub Pages. No server, no database. This is how it started:

![Chat excerpt: my first ask for a like button and comments on Supabase's free tier](../../assets/blog/personal-ai-agents-claude-duet/chat-the-ask.png)

The first answer was a plan with five choices left for me. I picked Google sign-in only for comments and said "go ahead".

[PR 56](https://github.com/traviteja-git/traviteja.info.io/pull/56) added about 1,300 lines: tables with row-level security, rate limits, a moderation queue, and a small fetch-based client instead of a new npm dependency. The feature stayed switched off until the settings existed, so merging it early was safe.

It didn't go cleanly, and the chat shows it:

![Chat excerpt: Claude admits Google won't accept supabase.co as an authorised domain](../../assets/blog/personal-ai-agents-claude-duet/chat-owning-a-mistake.png)

Signing in sent me to the home page instead of the post, because blog posts weren't on Supabase's list of allowed redirect URLs. Likes failed for signed-out readers until I turned on anonymous sign-ins. Each time, I described what I saw and got back the exact setting or a new PR. After I merged, it checked the live site:

![Chat excerpt: Claude watches the deploy and reports that comments work but likes need one Supabase switch](../../assets/blog/personal-ai-agents-claude-duet/chat-merged-and-live.png)

By the next day the like button had become a Medium-style clap, up to 50 per reader ([PR 68](https://github.com/traviteja-git/traviteja.info.io/pull/68)).

---

## Day 2: Analytics wouldn't add my service account

I asked whether posts could show view counts. Claude offered a live counter in Supabase starting from zero, or Google Analytics with all my history but a day behind. I picked Analytics.

[PR 61](https://github.com/traviteja-git/traviteja.info.io/pull/61) fetches all-time views from the GA4 Data API at deploy time and bakes them into the pages. No extra request for readers.

The Google Cloud part was mine: a service account, a JSON key and two GitHub secrets. Then Analytics refused to add the service account as a user:

![Chat excerpt: Claude finds that Analytics' Add users form now blocks service accounts and suggests the Admin API](../../assets/blog/personal-ai-agents-claude-duet/chat-ga4-workaround.png)

One call in Google's API explorer and the counts appeared. Later that day [PR 67](https://github.com/traviteja-git/traviteja.info.io/pull/67) added a "Popular this month" list and a public [stats page](/stats/).

---

## Days 3 to 7: Google was skipping 14 of my pages

The [MCP vs CLI post](/blog/mcp-vs-cli-for-ai-agents/) went out through the same chat in four PRs: the draft, the publish, and two rounds of fixes after an outside reviewer read it. The first draft ignored the writing guide in this repo. I asked whether it had followed the guide, and the next version did.

Then I asked about Search Console, which listed 14 of my pages as crawled or discovered but not indexed. [PR 78](https://github.com/traviteja-git/traviteja.info.io/pull/78) changed 26 files. Every page had described itself to Google as a "website + person" page. Now posts say BlogPosting, the blog index says Blog and About says AboutPage. Both reading guides are linked from every page. Eight titles and 13 descriptions that ran past what Google shows were cut to fit.

It also left one thing alone on purpose. Retargeting my Claude 101 post at "claude 101 quiz answers" would have misled searchers, because the post has no quiz.

The PR ended with a list of pages for me to send through Request indexing. Whether Google indexes them is Google's call.

---

## One chat on top, one task per ask

From the outside, Duet looks like one conversation. Underneath, each ask became a task with its own checklist, and follow-ups went to that task.

![How a request moved through Claude Duet: chat, task, pull request, my review and merge, deploy, live check](/diagrams/personal-agent-build-loop.svg)

If you've run Airflow, the shape is familiar. The main chat behaves like a scheduler, each task like a task instance with its own logs, and the morning brief like a scheduled DAG run. I can only describe what I saw, not how it works inside.

---

## I still merged every PR myself

Quite a lot, and most of it on purpose:

- I merged every one of the 22 PRs. Claude asked "Should I merge it?" and I kept that step.
- Google Cloud: the OAuth client, the consent screen and the service account.
- Supabase: the Google provider, anonymous sign-ins and redirect URLs.
- GitHub: every secret and variable. Keys went straight into GitHub, never into the chat.
- Search Console: the indexing requests and the sitemap.

Many PRs said the full site build hadn't been run, so I checked the live page after each merge. Claude was quick to admit a mistake, but I still spotted most of them.

---

## My time moved from typing to deciding

Every launch post promises the same four things, and in my week Duet delivered all four. The connectors worked, the morning brief showed up, the tasks kept going between my messages, and it asked before anything went live.

What I didn't expect was where my time went. I stopped writing boilerplate and spent it deciding: which sign-in, which counter, which Supabase project to reuse. That's the part I'd want to keep anyway.

Every big lab now wants to be the agent in your pocket. For me, the one that wins is the one that's honest about what it didn't check.

---

## References

- [Introducing Claude Duet](https://www.claude.com/resources/articles/claude-duet): Anthropic's launch post, plans, availability and the December 10 update
- [Bringing dots to more people in ChatGPT](https://openai.com/index/bringing-dots-to-more-people-in-chatgpt/): OpenAI's December 2 rollout, connected apps and approvals
- [Meta debuts its Muse AI agent](https://techcrunch.com/2026/09/08/meta-debuts-its-muse-ai-agent-will-consumers-trust-it/): TechCrunch on the September US launch
- [Meta launches Muse AI agent in EU](https://www.streetinsider.com/Corporate+News/Meta+launches+Muse+AI+agent+in+EU+with+task+automation+features/27443122.html): the December 7 EU launch
- [Meta launches Muse AI agent in India](https://dailypioneer.com/technology/meta-launches-muse-ai-agent-in-india-says-it-will-run-inside-whatsapp): the December 16 India launch, WhatsApp and local partners
- [Gemini agent in the Gemini app](https://9to5google.com/2026/12/14/gemini-app-agent/): 9to5Google on Google's December 14 launch
- [All the AI agents that can live in your text messages](https://techcrunch.com/2026/11/21/all-the-ai-agents-that-can-live-in-your-text-messages/): TechCrunch's list, including Instinct
- [GA4 Admin API: accessBindings.create](https://developers.google.com/analytics/devguides/config/admin/v1/rest/v1alpha/properties.accessBindings/create): the workaround for adding a service account

---

*If you want the reasoning behind how I let agents touch my tools, read [MCP vs CLI for AI agents](/blog/mcp-vs-cli-for-ai-agents/). And for keeping long agent sessions tidy, see [Claude Code subagents](/blog/claude-code-subagents/).*
