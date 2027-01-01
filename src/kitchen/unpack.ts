/** Loads a file that was gzipped when the art was exported, so it stays small on hosts that don't compress unknown file types. */
export async function unpack(url: string): Promise<ArrayBuffer> {
  const a = await fetch(url);
  if (!a.ok || !a.body) throw new Error(`could not load ${url}`);
  return new Response(a.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
