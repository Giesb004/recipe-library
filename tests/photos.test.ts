import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../worker';
import { normalizeCoverCredit } from '../src/lib/coverCredit';
import { photoQuery, searchPhotos } from '../src/lib/photoSearch';

const origin = 'https://example.test';
const src = 'https://pixabay.com/get/ab12_640.jpg';
const photo = {
  id: 12, pageURL: 'https://pixabay.com/photos/soup-12/', tags: 'soep, kom', user: 'Example', userImageURL: 'private',
  webformatURL: src, largeImageURL: src,
};

function setup(reply: () => Response = () => Response.json({ hits: [photo], totalHits: 60 })) {
  const remote = vi.fn(async (..._args: [string | URL, RequestInit?]) => reply());
  vi.stubGlobal('fetch', remote);
  const limit = vi.fn(async () => ({ success: true }));
  const env = {
    APP_ORIGIN: origin, IMPORT_KEY_HASH: '', PIXABAY_KEY: 'test-photo-key' as string | undefined, PHOTO_LIMIT: { limit },
    AI: { run: vi.fn() }, LIMIT: { limit },
  };
  const call = (path: string, headers: Record<string, string> = { Origin: origin }, method = 'GET') =>
    worker.fetch(new Request('https://worker.test/api/photos' + path, { method, headers }), env);
  return { call, env, limit, remote };
}

afterEach(() => vi.unstubAllGlobals());

describe('photo search worker', () => {
  it('searches in Dutch and returns only the fields the app needs', async () => {
    const { call, remote } = setup();
    const res = await call('?q=tomatensoep&page=2&lang=nl');
    expect(await res.json()).toEqual({
      more: true, photos: [{ id: 12, alt: 'soep, kom', artist: 'Example', page: photo.pageURL, thumbnail: src, image: src }],
    });
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(origin);
    const [url] = remote.mock.calls[0];
    expect(String(url)).toBe('https://pixabay.com/api/?key=test-photo-key&q=tomatensoep&lang=nl&image_type=photo&category=food&safesearch=true&page=2&per_page=24');
    expect((await (await call('?q=tomatensoep&page=3')).json()).more).toBe(false);
  });

  it('refuses other origins, bad input, a missing key and too many requests', async () => {
    const { call, env, limit, remote } = setup();
    expect((await call('?q=soep', { Origin: 'https://other.test' })).status).toBe(403);
    expect((await call('?q=soep', undefined, 'POST')).status).toBe(405);
    for (const bad of ['', '?q=s', '?q=soep&page=0', '?q=soep&page=99', '?q=' + 'x'.repeat(101)]) expect((await call(bad)).status).toBe(400);
    limit.mockResolvedValueOnce({ success: false });
    expect((await call('?q=soep')).status).toBe(429);
    env.PIXABAY_KEY = undefined;
    expect((await call('?q=soep')).status).toBe(503);
    expect(remote).not.toHaveBeenCalled();
  });

  it('downloads only Pixabay images and never sends the key along', async () => {
    const { call, remote } = setup(() => new Response('image', { headers: { 'Content-Type': 'image/jpeg' } }));
    const file = (value: string) => call('/file?src=' + encodeURIComponent(value));
    for (const bad of ['', 'https://other.test/get/a.jpg', 'http://pixabay.com/get/a.jpg', 'https://pixabay.com/api/?key=a.jpg', 'https://cdn.pixabay.com/user/a.jpg',
      'https://pixabay.com.other.test/get/a.jpg', 'https://x@pixabay.com/get/a.jpg', 'https://pixabay.com/get/../api/a.jpg']) {
      expect((await file(bad)).status).toBe(400);
    }
    expect(remote).not.toHaveBeenCalled();
    const res = await file(src);
    expect(await res.text()).toBe('image');
    expect(res.headers.get('Content-Type')).toBe('image/jpeg');
    expect(JSON.stringify(remote.mock.calls)).not.toContain('test-photo-key');
  });

  it('hides remote failures and refuses anything that is not an image', async () => {
    expect((await setup(() => new Response('secret details', { status: 401 })).call('?q=soep')).status).toBe(503);
    expect((await setup(() => new Response(null, { status: 429 })).call('?q=soep')).status).toBe(429);
    const html = setup(() => new Response('<p>', { headers: { 'Content-Type': 'text/html' } }));
    expect((await html.call('/file?src=' + encodeURIComponent(src))).status).toBe(503);
  });
});

describe('photo search in the app', () => {
  it.each([
    ['Romige pasta met zalm', 'pasta zalm'],
    ['Ovenschotel met kip en spinazie', 'ovenschotel kip spinazie'],
    ['Oma’s appeltaart (12 stukken)', 'appeltaart'],
    ['The Best Banana Bread', 'banana bread'],
    ['Snelle', 'snelle'],
    ['', ''],
  ])('shortens %s', (title, expected) => expect(photoQuery(title)).toBe(expected));

  it('tries fewer words when nothing is found', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const q = new URL(url).searchParams.get('q')!;
      asked.push(q);
      const found = { id: 12, alt: 'soep', artist: 'Example', page: photo.pageURL, thumbnail: src, image: src };
      return Response.json({ photos: q === 'ovenschotel' ? [found] : [], more: false });
    }));
    const result = await searchPhotos('ovenschotel kip spinazie', 1, 'nl', new AbortController().signal);
    expect(asked).toEqual(['ovenschotel kip spinazie', 'ovenschotel kip', 'ovenschotel']);
    expect(result).toMatchObject({ source: 'pixabay', query: 'ovenschotel', photos: [{ image: src }] });
  });

  it('accepts Pixabay credits only with a Pixabay page', () => {
    const credit = { title: 'Soep', artist: 'Example', sourceUrl: photo.pageURL, license: 'Pixabay' };
    expect(normalizeCoverCredit(credit)).toEqual(credit);
    expect(normalizeCoverCredit({ ...credit, sourceUrl: 'https://commons.wikimedia.org/wiki/File:A.jpg' })).toBeUndefined();
    expect(normalizeCoverCredit({ ...credit, license: 'CC BY 4.0' })).toBeUndefined();
    expect(normalizeCoverCredit({ ...credit, artist: '' })).toBeUndefined();
  });
});
