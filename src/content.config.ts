import { defineCollection, type SchemaContext } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

/** A picture that lies beside the text, such as ./shot.png. It is resized and compressed for you. */
const picture = (image: SchemaContext['image']) =>
  z.object({ src: image(), alt: z.string().min(1, 'Describe the picture for people who cannot see it') });
const web = z.string().regex(/^https?:\/\/\S+$/, 'Use a full address that starts with https://');
const link = z.object({
  label: z.string(),
  href: z
    .string()
    .regex(/^(https?:\/\/|mailto:)\S+$/, 'Use a full address that starts with https:// or mailto:')
    .optional(),
});

/** A result worth seeing first, such as { value: 70%, what: less setup time } */
const numbers = z.array(z.object({ value: z.string(), what: z.string() })).default([]);

const sections = defineCollection({
  loader: glob({ base: './src/content/sections', pattern: '*.md' }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      lead: z.string().optional(),
      photo: picture(image).optional(),
      links: z.array(link).default([]),
      jobs: z
        .array(
          z.object({
            role: z.string(),
            company: z.string(),
            /** What the button in the skills window says, when the full name is long. */
            short: z.string().optional(),
            place: z.string(),
            when: z.string(),
            did: z.string(),
            numbers,
            results: z.array(z.object({ name: z.string(), text: z.string() })).default([]),
            /** Spelled as in skills.md, the skills window shows where each was used. */
            tools: z.array(z.string()).default([]),
          }),
        )
        .default([]),
      groups: z.array(z.object({ name: z.string(), items: z.array(z.string()) })).default([]),
      /** Short facts, such as { name: Based in, value: Vancouver } */
      facts: z.array(z.object({ name: z.string(), value: z.string() })).default([]),
      file: z.string().regex(/^\//, 'Put the file in /public and start its name with /').optional(),
    }),
});

const projects = defineCollection({
  loader: glob({ base: './src/content/projects', pattern: '*.md' }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      order: z.number(),
      summary: z.string(),
      intro: z.string(),
      role: z.string(),
      year: z.string(),
      tools: z.array(z.string()),
      numbers,
      /** How the parts connect, in order. */
      flow: z.array(z.object({ name: z.string(), items: z.array(z.string()) })).default([]),
      code: web.optional(),
      live: web.optional(),
      image: picture(image).optional(),
      details: z.array(picture(image)).default([]),
    }),
});

export const collections = { sections, projects };
