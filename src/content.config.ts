import { defineCollection, z } from 'astro:content';

const blog = defineCollection({
  type: 'content',
  schema: ({ image }) => z.object({
    title:       z.string(),
    // Optional shorter title for <title>/search results (keep under ~60 chars); the H1 uses `title`.
    seoTitle:    z.string().optional(),
    description: z.string(),
    date:        z.string(),
    updatedDate: z.string().optional(),
    tags:        z.array(z.string()).optional().default([]),
    image:       image().optional(),
    draft:       z.boolean().optional().default(false),
    tocNumbered: z.boolean().optional().default(true),
  }),
});

const projects = defineCollection({
  type: 'content',
  schema: z.object({
    title:       z.string(),
    description: z.string(),
    tech:        z.array(z.string()),
    github:      z.string().url().optional(),
    liveUrl:     z.string().url().optional(),
    featured:    z.boolean().optional().default(false),
  }),
});

export const collections = { blog, projects };
