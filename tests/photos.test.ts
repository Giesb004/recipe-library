import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../worker';
import { normalizeCoverCredit } from '../src/lib/coverCredit';
import { photoQuery } from '../src/lib/pexels';

const origin = 'https://example.test';
const src = 'https://images.pexels.com/photos/12/soup.jpeg?auto=compress&h=350';
const photo = {
  id: 12, url: 'https://www.pexels.com/photo/soup-12/', alt: null, photographer: 'Example', photographer_url: 'private',
  src: { medium: src, large: src },
};

function setup(reply: () => Response = () => Response.json({ photos: [photo], next_page: 'x' })) {
  const remote = vi.fn(async (..._args: [string | URL, RequestInit?]) => reply());
  vi.stubGlobal('fetch', remote);
  const limit = vi.fn(async () => ({ success: true }));
  const env = {
    APP_ORIGIN: origin, IMPORT_KEY_HASH: '', PEXELS_KEY: 'test-pexels-key' as string | undefined, PHOTO_LIMIT: { limit },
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
      more: true, photos: [{ id: 12, alt: '', artist: 'Example', page: photo.url, thumbnail: src, image: src }],
    });
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(origin);
    const [url, init] = remote.mock.calls[0];
    expect(String(url)).toBe('https://api.pexels.com/v1/search?query=tomatensoep&page=2&per_page=24&locale=nl-NL');
    expect(init?.headers).toEqual({ Authorization: 'test-pexels-key' });
  });

  it('refuses other origins, bad input, a missing key and too many requests', async () => {
    const { call, env, limit, remote } = setup();
    expect((await call('?q=soep', { Origin: 'https://other.test' })).status).toBe(403);
    expect((await call('?q=soep', undefined, 'POST')).status).toBe(405);
    for (const bad of ['', '?q=s', '?q=soep&page=0', '?q=soep&page=99', '?q=' + 'x'.repeat(121)]) expect((await call(bad)).status).toBe(400);
    limit.mockResolvedValueOnce({ success: false });
    expect((await call('?q=soep')).status).toBe(429);
    env.PEXELS_KEY = undefined;
    expect((await call('?q=soep')).status).toBe(503);
    expect(remote).not.toHaveBeenCalled();
  });

  it('downloads only Pexels images and never sends the key along', async () => {
    const { call, remote } = setup(() => new Response('image', { headers: { 'Content-Type': 'image/jpeg' } }));
    const file = (value: string) => call('/file?src=' + encodeURIComponent(value));
    for (const bad of ['', 'https://other.test/photos/1/a.jpg', 'http://images.pexels.com/photos/1/a.jpg', 'https://images.pexels.com/users/1/a.jpg',
      'https://images.pexels.com.other.test/photos/1/a.jpg', 'https://x@images.pexels.com/photos/1/a.jpg']) {
      expect((await file(bad)).status).toBe(400);
    }
    expect(remote).not.toHaveBeenCalled();
    const res = await file(src);
    expect(await res.text()).toBe('image');
    expect(res.headers.get('Content-Type')).toBe('image/jpeg');
    expect(JSON.stringify(remote.mock.calls)).not.toContain('test-pexels-key');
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

  it('accepts Pexels credits only with a Pexels photo page', () => {
    const credit = { title: 'Soep', artist: 'Example', sourceUrl: photo.url, license: 'Pexels' };
    expect(normalizeCoverCredit(credit)).toEqual(credit);
    expect(normalizeCoverCredit({ ...credit, sourceUrl: 'https://commons.wikimedia.org/wiki/File:A.jpg' })).toBeUndefined();
    expect(normalizeCoverCredit({ ...credit, license: 'CC BY 4.0' })).toBeUndefined();
    expect(normalizeCoverCredit({ ...credit, artist: '' })).toBeUndefined();
  });
});
