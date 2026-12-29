import type { PhotoResult, PhotoSearchResponse } from '../src/lib/pexels';

const API = 'https://api.pexels.com/v1/search';
const PER_PAGE = 24;
const MAX_IMAGE = 5 * 1024 * 1024;

export interface PhotoEnv {
  PEXELS_KEY?: string;
  PHOTO_LIMIT?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

interface PexelsPhoto {
  id: number;
  url: string;
  alt: string | null;
  photographer: string;
  src: { medium: string; large: string };
}

/** Only photo files on the Pexels image host, never an arbitrary URL. */
function imageUrl(value: string | null): URL | null {
  let url: URL;
  try {
    url = new URL(value ?? '');
  } catch {
    return null;
  }
  if (url.origin !== 'https://images.pexels.com' || url.username || url.password) return null;
  return /^\/photos\/\d+\/[\w.-]+\.(?:jpe?g|png|webp)$/i.test(url.pathname) ? url : null;
}

async function search(params: URLSearchParams, key: string): Promise<PhotoSearchResponse | number> {
  const query = params.get('q')?.trim() ?? '';
  const page = Number(params.get('page') ?? '1');
  if (query.length < 2 || query.length > 120 || !Number.isInteger(page) || page < 1 || page > 20) return 400;
  const response = await fetch(API + '?' + new URLSearchParams({
    query, page: String(page), per_page: String(PER_PAGE), locale: params.get('lang') === 'en' ? 'en-US' : 'nl-NL',
  }), { headers: { Authorization: key }, signal: AbortSignal.timeout(10000) });
  if (response.status === 429) return 429;
  if (!response.ok) return 503;
  const data = (await response.json()) as { photos: PexelsPhoto[]; next_page?: unknown };
  const photos = data.photos.flatMap((photo): PhotoResult[] => {
    if (!imageUrl(photo.src.medium) || !imageUrl(photo.src.large)) return [];
    return [{ id: photo.id, alt: photo.alt ?? '', artist: photo.photographer, page: photo.url, thumbnail: photo.src.medium, image: photo.src.large }];
  });
  return { photos, more: Boolean(data.next_page) };
}

async function download(params: URLSearchParams): Promise<Response | number> {
  const url = imageUrl(params.get('src'));
  if (!url) return 400;
  url.search = '?auto=compress&cs=tinysrgb&w=1200';
  const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
  const type = response.headers.get('Content-Type')?.split(';')[0] ?? '';
  if (response.status !== 200 || !/^image\/(?:jpeg|png|webp)$/.test(type)) return 503;
  if (Number(response.headers.get('Content-Length')) > MAX_IMAGE) return 413;
  return new Response(response.body, { headers: { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' } });
}

/**
 * Searches Pexels for the app. The API key stays here. No import code is needed,
 * so a rate limit protects the free Pexels allowance.
 */
export async function handlePhotos(request: Request, env: PhotoEnv, origin: string): Promise<Response> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET',
    Vary: 'Origin',
  };
  const fail = (status: number) => new Response(null, { status, headers: { ...headers, 'Cache-Control': 'no-store' } });
  if (request.method === 'OPTIONS') return fail(204);
  if (request.method !== 'GET') return fail(405);
  if (!env.PEXELS_KEY || !env.PHOTO_LIMIT) return fail(503);
  try {
    if (!(await env.PHOTO_LIMIT.limit({ key: 'photos' })).success) return fail(429);
    const { pathname, searchParams } = new URL(request.url);
    const result = pathname === '/api/photos/file' ? await download(searchParams) : await search(searchParams, env.PEXELS_KEY);
    if (typeof result === 'number') return fail(result);
    const response = result instanceof Response ? result : Response.json(result);
    for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
    response.headers.set('Cache-Control', 'private, max-age=3600');
    return response;
  } catch {
    return fail(503);
  }
}
