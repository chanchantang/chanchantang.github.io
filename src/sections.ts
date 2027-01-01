import { getEntry } from 'astro:content';

/** The five sections, in the order people usually read a portfolio. */
const ORDER = ['about', 'projects', 'experience', 'skills', 'resume'] as const;
export type Section = (typeof ORDER)[number];

export async function sections(): Promise<{ id: Section; title: string }[]> {
  return Promise.all(
    ORDER.map(async (id) => ({
      id,
      title: id === 'projects' ? 'Projects' : ((await getEntry('sections', id))?.data.title ?? id),
    })),
  );
}
