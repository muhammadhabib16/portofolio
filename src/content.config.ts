import { defineCollection, z } from 'astro:content';
import { glob, file } from 'astro/loaders';

const work = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/work' }),
  schema: z.object({
    order: z.number(),
    circledIndex: z.string(),
    index: z.string(),
    title: z.string(),
    year: z.string(),
    badge: z.string(),
    featured: z.boolean().default(false),
    summary: z.string(),
    tags: z.array(z.string()).min(1),
    previewImage: z.string().optional(),
    repoUrl: z.string().optional(),
    liveUrl: z.string().optional(),
    contextProblem: z.string(),
    approachArchitecture: z.string(),
    roleLabel: z.string(),
    roleAndFocus: z.string(),
    highlights: z.array(z.string()),
  }),
});

const notes = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/notes' }),
  schema: z.object({
    order: z.number(),
    index: z.string(),
    code: z.string(),
    date: z.string(),
    readTime: z.string(),
    jpTag: z.string(),
    category: z.string(),
    tabClass: z.enum(['folder-tab-indigo', 'folder-tab-cyan', 'folder-tab-yellow']),
    title: z.string(),
    excerpt: z.string(),
    tags: z.array(z.string()),
    takeaways: z.array(z.string()),
  }),
});

const experiences = defineCollection({
  loader: file('src/content/data/experiences.json', {
    parser: (text) => JSON.parse(text).items,
  }),
  schema: z.object({
    id: z.string(),
    order: z.number(),
    period: z.string(),
    role: z.string(),
    organization: z.string(),
    impact: z.string(),
  }),
});

const techStack = defineCollection({
  loader: file('src/content/data/tech-stack.json', {
    parser: (text) => JSON.parse(text).items,
  }),
  schema: z.object({
    id: z.string(),
    order: z.number(),
    tabCode: z.string(),
    shortLabel: z.string(),
    title: z.string(),
    jpLabel: z.string(),
    sheetTheme: z.enum([
      'folder-theme-deep',
      'folder-theme-white',
      'folder-theme-cyan',
      'folder-theme-indigo',
    ]),
    focus: z.string(),
    items: z.array(
      z.object({
        name: z.string(),
        role: z.string(),
      })
    ),
  }),
});

const honors = defineCollection({
  loader: file('src/content/data/honors.json', {
    parser: (text) => JSON.parse(text).items,
  }),
  schema: z.object({
    id: z.string(),
    order: z.number(),
    index: z.string(),
    year: z.string(),
    jpTag: z.string(),
    title: z.string(),
    context: z.string(),
    accentClass: z.string(),
  }),
});

export const collections = {
  work,
  notes,
  experiences,
  techStack,
  honors,
};
