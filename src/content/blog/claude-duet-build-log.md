---
title: "Claude Duet Build Log: 21 PRs From a Personal AI Agent"
description: "I shipped claps, comments and GA4 view counts to my blog from Claude Duet in four days. How I connected Supabase and GitHub, and what I still did by hand."
date: "2026-12-16"
tags: ["claude", "ai-agents", "supabase", "github", "productivity"]
draft: true
---

<!-- REVIEW NOTES (remove before publishing)
- Hero image: not made yet. Gemini prompt is in the PR description.
- RAVI: the GitHub setup paragraph is a placeholder. How did you connect GitHub to Duet? I couldn't see that step in the chat.
- RAVI: did you do most of this from your phone? If so, say it in the intro. I left it out because I couldn't confirm it.
- The chat images are recreated from the chat text, word for word, not app screenshots. Swap in real screenshots if you prefer.
- Industry facts checked Dec 16, 2026. Re-check before publishing, these products change weekly.
- Sitemap and reading-guide entries are left for the publish step.
-->

Between December 11 and 14, I merged 21 pull requests into this site. Likes and comments, then claps. View counts from Google Analytics. A public stats page. A new blog post with two review rounds and an Instagram carousel to go with it.

I asked for each one in a chat with Claude Duet, and the code came back as a PR for me to review.

This is the build log: how I set it up, what it built, where it got things wrong, and what I still had to do myself.

---

## Every AI lab is shipping the same thing

Before the log, some context. Duet isn't a one-off.

On December 16, 2026, Meta launched Muse in India, its personal agent that runs in its own app and inside WhatsApp, with partners like Zomato, Swiggy, MakeMyTrip and BookMyShow. It launched in the US in September. OpenAI started rolling out its Dots agents to ChatGPT Plus users worldwide on December 3. Google announced its new Gemini agent on December 14, starting in the US, Canada, Australia and South Korea. Anthropic took Claude Duet out of research preview on December 10.

Then there are the startups. TechCrunch keeps a list of more than twenty agents that live in your text messages. One of them, Instinct, raised $1 billion in September while still in private beta.

Read the launch posts side by side and they describe the same product:

- You connect your apps: mail, calendar, payments, the tools you work in.
- It learns what matters to you. Duet and Gemini both send a morning summary.
- It keeps working after you close the app.
- It asks before anything that speaks or spends for you.

As a data engineer, that list reads like an orchestration platform with a chat window on top. Connectors are the sources, the agent is the scheduler and you are the approval gate.

So the interesting question is no longer whether you'll have a personal agent. It's what it's actually like to hand one real work. Here's my answer for one site and four days.

---

## Setting it up: the apps I connected

Duet is a separate app from the regular Claude chat, on iOS, Android and claude.ai. Anthropic's page says it's included in the Pro, Max, Ultra and Team plans, uses the same usage limits as the rest of Claude, and isn't available in the EEA, the UK or Switzerland. I'm in India, so it worked for me.

Setup is a set of connections. You don't fill in a form. Claude asks for an app when a task needs it.

**Gmail.** The first thing Duet did was tell me my Gmail sign-in had lapsed, with a card to reconnect it. Mail feeds the morning brief. I didn't need it for the site work at all.

**GitHub.** <!-- RAVI: one or two lines on how you connected GitHub, and what you had to allow. --> Once it was connected, Claude cloned my repo, made changes on a branch and opened PRs. Nothing reached `main` without my merge.

**Supabase.** This one shows the flow best. I asked for likes and comments and said I'd like to use Supabase. Claude built the code first. When I asked whether we still needed to set up Supabase, it said yes, and that if I connected Supabase it could run the database script itself.

I connected it. A couple of minutes later:

![Chat excerpt: Claude asks whether to wake a paused Supabase project from June or create a new one in Mumbai](../../assets/blog/claude-duet-build-log/chat-connecting-supabase.png)

It found a paused project from June, woke it up, applied two migrations and ran Supabase's security advisor. Then it handed me the two public values for my GitHub settings.

I also connected Windsor.ai for Instagram stats. Not needed for this site, but it shows how far the connector list goes.

---

## Day 1: likes and comments on a static site

My site is Astro on GitHub Pages. No server, no database. This is how it started:

![Chat excerpt: my first ask for a like button and comments on Supabase's free tier](../../assets/blog/claude-duet-build-log/chat-the-ask.png)

The first answer was a plan, written up as a doc, with five choices left for me. I picked Google sign-in only for comments. Then I said "go ahead".

[PR 56](https://github.com/traviteja-git/traviteja.info.io/pull/56) added about 1,300 lines: tables with row-level security, rate limits, a moderation queue where my approval of a reader's first comment trusts them from then on, and a small fetch-based client instead of a new npm dependency. The feature stayed switched off until the settings existed, so merging it early was safe.

It didn't go cleanly, and I like that the chat shows it:

![Chat excerpt: Claude admits Google won't accept supabase.co as an authorised domain](../../assets/blog/claude-duet-build-log/chat-owning-a-mistake.png)

Signing in sent me to the home page instead of the post, because blog posts weren't on Supabase's list of allowed redirect URLs. Likes failed for signed-out readers until I turned on anonymous sign-ins. Each time, I described what I saw and got back the exact setting or a new PR.

After I merged, it checked the live site:

![Chat excerpt: Claude watches the deploy and reports that comments work but likes need one Supabase switch](../../assets/blog/claude-duet-build-log/chat-merged-and-live.png)

By the end of day 2 the like button had become a thumbs-up, then a Medium-style clap with up to 50 per reader ([PR 68](https://github.com/traviteja-git/traviteja.info.io/pull/68)). When I said the buttons loaded late, it found the cause. The page waited for every image, the analytics script and a sign-in renewal before asking for counts, about three seconds in all ([PR 60](https://github.com/traviteja-git/traviteja.info.io/pull/60)).

---

## Day 2: view counts and a stats page

I asked whether posts could show view counts. Claude offered two options: a live counter in Supabase starting from zero, or Google Analytics with all my history but a day behind. I picked Analytics.

[PR 61](https://github.com/traviteja-git/traviteja.info.io/pull/61) fetches all-time views from the GA4 Data API at deploy time and bakes them into the pages, with a daily rebuild at 6:30 AM IST. No extra request for readers.

The Google Cloud part was mine: a service account, a JSON key and two GitHub secrets. Then Analytics refused to add the service account as a user. I asked whether something had changed:

![Chat excerpt: Claude finds that Analytics' Add users form now blocks service accounts and suggests the Admin API](../../assets/blog/claude-duet-build-log/chat-ga4-workaround.png)

One call in Google's API explorer and the counts appeared. Later that day [PR 67](https://github.com/traviteja-git/traviteja.info.io/pull/67) added a "Popular this month" list and a public [stats page](/stats/).

---

## Days 3 and 4: writing and shipping a post

The [MCP vs CLI post](/blog/mcp-vs-cli-for-ai-agents/) went out through the same chat. It took four PRs, from 73 to 76: the draft, the publish, and two rounds of fixes after an outside reviewer read it.

The first draft ignored the writing guide that sits in this repo. I noticed, asked whether it had followed the guide, and the next version did. I also gave it my real usage numbers, which turned a generic post into mine. Then it made an eight-slide Instagram carousel from the finished article. Posting it is still my job.

---

## How the work gets split

From the outside, Duet looks like one conversation. Underneath, each ask became a task with its own checklist. When I sent a follow-up, the chat said "Passed that on" and the answer came back from that task.

![How a request moved through Claude Duet: chat, task, pull request, my review and merge, deploy, live check](/diagrams/claude-duet-build-loop.svg)

That felt familiar. The main chat behaves like a scheduler, each task like a task instance with its own logs, and the morning brief like a scheduled DAG run. I can only describe what I saw, not how it works inside. But if you've run Airflow, the shape will make sense to you.

---

## What I still did myself

Quite a lot, and most of it on purpose:

- I merged every one of the 21 PRs. Claude asked "Should I merge it?" and I kept that step.
- Google Cloud: the OAuth client, the consent screen and the service account.
- Supabase: the Google provider, anonymous sign-ins and redirect URLs.
- GitHub: every secret and variable. Keys went straight into GitHub, never into the chat.
- Search Console and the sitemap stay with me too.

It also has gaps. Many PRs said the full site build hadn't been run, so I checked the live page after each merge. Claude was quick to admit a mistake, but I still had to spot most of them.

---

## Would I do it again?

Yes. Four days got me features that had sat on my list, and every change came to me as a PR I could read before it went live.

What changed is where my time went. I stopped writing boilerplate and spent my time deciding: which sign-in, which counter, which project to reuse. That's the part I'd want to keep anyway.

Every big lab now wants to be the agent in your pocket. The one that wins, for me, is the one that's honest about what it didn't check.

---

## References

- [Introducing Claude Duet](https://www.claude.com/resources/articles/claude-duet): Anthropic's launch post, plans and availability, and the December 10 update
- [Meta launches Muse AI agent in India](https://dailypioneer.com/technology/meta-launches-muse-ai-agent-in-india-says-it-will-run-inside-whatsapp): the India launch, WhatsApp and local partners
- [Meta debuts its Muse AI agent](https://techcrunch.com/2026/09/08/meta-debuts-its-muse-ai-agent-will-consumers-trust-it/): TechCrunch on the September US launch
- [OpenAI brings Dots to ChatGPT Plus users worldwide](https://analyticsindiamag.com/ai-news/openai-brings-its-dots-personal-ai-agents-to-chatgpt-plus-users-worldwide): Analytics India Magazine on the December 3 rollout
- [Meet the new Gemini agent](https://blog.google/innovation-and-ai/products/gemini-app/new-gemini-agent/): Google's December 14 announcement
- [All the AI agents that can live in your text messages](https://techcrunch.com/2026/11/21/all-the-ai-agents-that-can-live-in-your-text-messages/): TechCrunch's list, including Instinct
- [GA4 Admin API: accessBindings.create](https://developers.google.com/analytics/devguides/config/admin/v1/rest/v1alpha/properties.accessBindings/create): the workaround for adding a service account

---

*If you want the reasoning behind how I let agents touch my tools, read [MCP vs CLI for AI agents](/blog/mcp-vs-cli-for-ai-agents/). And for keeping long agent sessions tidy, see [Claude Code subagents](/blog/claude-code-subagents/).*
