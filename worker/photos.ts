import type { PhotoResult, PhotoSearchResponse } from '../src/lib/photoSearch';

const API = 'https://pixabay.com/api/';
const PER_PAGE = 24;
// Pixabay asks to cache searches for a day; its image links stay valid equally long.
const CACHE_SECONDS = 24 * 60 * 60;
const MAX_RESULTS = 500;
const MAX_IMAGE = 5 * 1024 * 1024;

export interface PhotoEnv {
  PIXABAY_KEY?: string;
  PHOTO_LIMIT?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

interface PixabayPhoto {
  id: number;
  pageURL: string;
  tags: string;
  user: string;
  webformatURL: string;
  largeImageURL: string;
}

/** Only Pixabay photo files, never an arbitrary URL. */
function imageUrl(value: string | null): URL | null {
  let url: URL;
  try {
    url = new URL(value ?? '');
  } catch {
    return null;
  }
  if (url.username || url.password || url.search) return null;
  const path = url.origin === 'https://pixabay.com' ? /^\/get\/[\w-]+\.(?:jpe?g|png|webp)$/i
    : url.origin === 'https://cdn.pixabay.com' ? /^\/photo\/[\w/-]+\.(?:jpe?g|png|webp)$/i : null;
  return path?.test(url.pathname) ? url : null;
}

async function search(params: URLSearchParams, key: string): Promise<PhotoSearchResponse | number> {
  const query = params.get('q')?.trim() ?? '';
  const page = Number(params.get('page') ?? '1');
  if (query.length < 2 || query.length > 100 || !Number.isInteger(page) || page < 1 || page > 20) return 400;
  const response = await fetch(API + '?' + new URLSearchParams({
    key, q: query, lang: params.get('lang') === 'en' ? 'en' : 'nl', image_type: 'photo', category: 'food', safesearch: 'true',
    page: String(page), per_page: String(PER_PAGE),
  }), {
    signal: AbortSignal.timeout(10000),
    // Cloudflare-specific option: only successful searches are cached.
    cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': CACHE_SECONDS, '300-599': -1 } },
  } as RequestInit);
  if (response.status === 429) return 429;
  if (!response.ok) return 503;
  const data = (await response.json()) as { hits: PixabayPhoto[]; totalHits: number };
  const photos = data.hits.flatMap((photo): PhotoResult[] => {
    if (!imageUrl(photo.webformatURL) || !imageUrl(photo.largeImageURL)) return [];
    return [{ id: photo.id, alt: photo.tags, artist: photo.user, page: photo.pageURL, thumbnail: photo.webformatURL, image: photo.largeImageURL }];
  });
  return { photos, more: page * PER_PAGE < Math.min(data.totalHits, MAX_RESULTS) };
}

async function download(params: URLSearchParams): Promise<Response | number> {
  const url = imageUrl(params.get('src'));
  if (!url) return 400;
  const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
  const type = response.headers.get('Content-Type')?.split(';')[0] ?? '';
  if (response.status !== 200 || !/^image\/(?:jpeg|png|webp)$/.test(type)) return 503;
  if (Number(response.headers.get('Content-Length')) > MAX_IMAGE) return 413;
  return new Response(response.body, { headers: { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' } });
}

/**
 * Searches Pixabay for the app. The API key stays here. No import code is needed,
 * so a rate limit protects the free Pixabay allowance.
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
  if (!env.PIXABAY_KEY || !env.PHOTO_LIMIT) return fail(503);
  try {
    if (!(await env.PHOTO_LIMIT.limit({ key: 'photos' })).success) return fail(429);
    const { pathname, searchParams } = new URL(request.url);
    const result = pathname === '/api/photos/file' ? await download(searchParams) : await search(searchParams, env.PIXABAY_KEY);
    if (typeof result === 'number') return fail(result);
    const response = result instanceof Response ? result : Response.json(result);
    for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
    response.headers.set('Cache-Control', 'private, max-age=3600');
    return response;
  } catch {
    return fail(503);
  }
}
