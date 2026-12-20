// Topic hubs: curated reading paths shown at /guides/<id>/.
// Each post slug must match a file in src/content/blog/. Drafts and missing
// slugs are skipped at build time, so a guide never links to a dead page.

export interface GuideSection {
  heading: string;
  posts: { slug: string; why: string }[];
}

export interface Guide {
  id: string;
  title: string;
  shortTitle: string;
  description: string;
  intro: string;
  sections: GuideSection[];
}

export const guides: Guide[] = [
  {
    id: 'claude',
    title: 'Claude for Engineers: A Reading Guide',
    shortTitle: 'Claude for engineers',
    description:
      'Every Claude article on traviteja.com in reading order: getting good answers, how the API works, Claude Code subagents and skills, and the architect exam.',
    intro:
      "I've written a lot about Claude this year, from first prompts to multi-agent setups. This page puts those posts in the order I'd read them if I were starting today. Skip ahead if you already use Claude daily.",
    sections: [
      {
        heading: 'Start here',
        posts: [
          { slug: 'what-is-claude-ai', why: 'What Claude is good at, and where I still double-check it.' },
          { slug: 'claude-101-how-to-get-good-answers', why: 'The four parts of a request that gets a useful first answer.' },
          { slug: 'ai-collaboration-tips', why: 'How to review AI output for your system, not just the prompt.' },
        ],
      },
      {
        heading: 'How it works under the hood',
        posts: [
          { slug: 'how-claude-works-architecture', why: 'Tokens, the context window, prompt caching and tool use.' },
          { slug: 'claude-api-beginners-guide', why: 'Your first API calls and what changes in production.' },
        ],
      },
      {
        heading: 'Claude Code',
        posts: [
          { slug: 'make-your-repo-ai-ready', why: 'Set up the repo so every suggestion starts from the right context.' },
          { slug: 'claude-code-subagents', why: 'Delegate work without filling your main session.' },
          { slug: 'claude-agent-skills', why: 'Package instructions you keep retyping.' },
          { slug: 'mcp-vs-cli-for-ai-agents', why: 'When an agent should run a CLI and when it needs an MCP server.' },
        ],
      },
      {
        heading: 'The bigger picture',
        posts: [
          { slug: 'personal-ai-agents-claude-duet', why: 'What it was like to hand a personal agent a week of real work.' },
          { slug: 'prompt-engineering-to-agent-orchestration', why: 'How the job moved from prompts to orchestrating agents.' },
          { slug: '7-skills-to-master-ai-2026', why: 'The habits that matter more than any single tool.' },
          { slug: 'claude-certified-architect-exam-guide', why: 'What the Claude Certified Architect exam actually tests.' },
        ],
      },
    ],
  },
  {
    id: 'airflow',
    title: 'Apache Airflow: A Reading Guide',
    shortTitle: 'Apache Airflow',
    description:
      'Every Apache Airflow article in reading order: architecture, a local Docker Compose install, a real pipeline project and the Astronomer Champions program.',
    intro:
      "Airflow is the tool I've spent the most production hours with. These posts go from how it's built, to running it on your laptop, to how we used it on a real customer data platform.",
    sections: [
      {
        heading: 'Learn the basics',
        posts: [
          { slug: 'airflow-architecture-simplified', why: 'What the scheduler, webserver, workers and metadata database each do.' },
          { slug: 'airflow-installation-docker-compose', why: 'Run Airflow locally with Docker Compose or Podman Compose.' },
        ],
      },
      {
        heading: 'Airflow in practice',
        posts: [
          { slug: 'solving-data-pipeline-challenges-with-airflow', why: 'Why we moved a customer data platform from Talend to Airflow.' },
        ],
      },
      {
        heading: 'Community',
        posts: [
          { slug: 'handbook-airflow-champion', why: 'How I became an Astronomer Champion for Apache Airflow.' },
        ],
      },
    ],
  },
];

/** The first guide that lists this post, with its position in that guide. */
export function guideFor(slug: string): { guide: Guide; index: number; total: number } | undefined {
  for (const guide of guides) {
    const slugs = guide.sections.flatMap(s => s.posts.map(p => p.slug));
    const index = slugs.indexOf(slug);
    if (index !== -1) return { guide, index, total: slugs.length };
  }
  return undefined;
}
