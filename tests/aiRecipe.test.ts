import { describe, expect, it, vi } from 'vitest';
import worker from '../worker';
import { MAX_TEXT, MAX_BODY, readExtraction } from '../src/lib/aiRecipe';
import { hashBytes } from '../src/lib/image';

const origin = 'https://example.test';
const key = 'example-test-only-code';
const data = {
  title: 'Pannenkoeken', servings: 4, prepTime: 0, cookTime: 10, totalTime: 0,
  groups: [{ name: '', ingredients: ['250 g bloem', '½ tl zout'] }],
  steps: ['Meng het beslag.', 'Bak in de pan.'], notes: '',
};
async function setup() {
  const run = vi.fn(async () => ({ response: JSON.stringify(data) as unknown }));
  const limit = vi.fn(async () => ({ success: true }));
  const env = {
    APP_ORIGIN: origin, IMPORT_KEY_HASH: await hashBytes(new TextEncoder().encode(key)),
    AI: { run }, LIMIT: { limit },
  };
  function call(body: unknown, headers: Record<string, string> = {}, method = 'POST') {
    return worker.fetch(new Request('https://worker.test/api/recognize', {
      method, headers: { Origin: origin, 'Content-Type': 'application/json', Authorization: 'Bearer ' + key, ...headers },
      body: method === 'POST' ? JSON.stringify(body) : undefined,
    }), env);
  }
  return { run, limit, call, env };
}

describe('Cloudflare recipe import', () => {
  it('handles the preflight and requires the allowed origin and a private import code', async () => {
    const { call, run, env } = await setup();
    const res = await call(null, {}, 'OPTIONS');
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(origin);
    expect((await call(null, {}, 'GET')).status).toBe(405);
    expect((await call({}, { Origin: 'https://other.test' })).status).toBe(403);
    expect((await call({}, { Authorization: '' })).status).toBe(401);
    expect((await call({}, { Authorization: 'Bearer invalid-code-for-test' })).status).toBe(401);
    env.IMPORT_KEY_HASH = '';
    expect((await call({ text: 'test' })).status).toBe(503);
    expect(run).not.toHaveBeenCalled();
  });

  it('accepts text and returns only known recipe fields', async () => {
    const { run, call } = await setup();
    run.mockResolvedValueOnce({ response: { ...data, id: 'existing-id', favorite: true } });
    const res = await call({ text: 'recipe', unrelated: 'secret' });
    expect(await res.json()).toEqual(data);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(JSON.stringify(run.mock.calls)).not.toContain('secret');
  });

  it('sends only ordered inline photos and accepts serialized JSON', async () => {
    const { run, call } = await setup();
    const photos = ['data:image/jpeg;base64,/9j/AAAA', 'data:image/jpeg;base64,/9j/BBBB'];
    const res = await call({ photos });
    expect(await res.json()).toEqual(data);
    expect(run).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      messages: [expect.anything(), { role: 'user', content: [
        expect.anything(), ...photos.map((url) => ({ type: 'image_url', image_url: { url } })),
      ] }],
    }));
  });

  it('rejects invalid and excessive input before invoking AI', async () => {
    const { call, run } = await setup();
    for (const body of [null, {}, { text: ' ' }, { text: 'x'.repeat(MAX_TEXT + 1) },
      { text: 'x', photos: [] }, { photos: ['https://other.test'] }, { photos: [] },
      { photos: Array(4).fill('data:image/jpeg;base64,/9j/AAAA') }]) {
      expect((await call(body)).status).toBe(400);
    }
    expect((await call({ text: 'x'.repeat(MAX_BODY) })).status).toBe(413);
    expect(run).not.toHaveBeenCalled();
  });

  it('handles limits, unrecognisable content, truncation and remote errors safely', async () => {
    const { call, run, limit } = await setup();
    limit.mockResolvedValueOnce({ success: false });
    expect((await call({ text: 'test' })).status).toBe(429);
    expect(run).not.toHaveBeenCalled();
    run.mockResolvedValueOnce({ response: 'bad json' });
    expect((await call({ text: 'test' })).status).toBe(422);
    run.mockRejectedValueOnce(new Error('internal details'));
    const res = await call({ text: 'test' });
    expect(res.status).toBe(503);
    expect(await res.text()).toBe('');
    expect(() => readExtraction({ ...data, steps: [], groups: [] })).toThrow();
    expect(() => readExtraction({ ...data, servings: -1 })).toThrow();
  });
});

describe('AI review draft', () => {
  it('keeps scaling, original ingredient text, conversions and empty fields', async () => {
    const { toDraft } = await import('../src/lib/aiImport');
    const { recipe, warnings } = toDraft({ ...data, steps: ['Preheat to 350°F.'] });
    expect(recipe.ingredientGroups[0].ingredients[1]).toMatchObject({ originalText: '½ tl zout', quantity: 0.5 });
    expect(recipe.steps[0].text).toContain('°C');
    expect(recipe.prepTime).toBeNull();
    expect(recipe.servings).toBe(4);
    expect(warnings.join(' ')).toContain('AI');
    expect(toDraft(data).recipe.id).not.toBe(recipe.id);
  });
});
