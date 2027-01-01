import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';

/** Every page a search engine should know. Empty until the site has its address. */
export const GET: APIRoute = async ({ site }) => {
  const pages = ['/', ...(await getCollection('projects')).map((p) => `/projects/${p.id}/`)],
    list = site ? pages.map((p) => `<url><loc>${new URL(p, site).href}</loc></url>`).join('') : '';
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${list}</urlset>`,
  );
};
