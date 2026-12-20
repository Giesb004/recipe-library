import { DurableObject } from 'cloudflare:workers';

const MAX_PART = 1024 * 1024 + 28;
const MAX_MANIFEST = 1500000;
const partName = /^[a-f0-9]{64}$/;
const failed = (status: number) => new Response(null, { status });

type Head = { version: string; updatedAt: number; bytes: number; parts: string[]; files: string[] };

async function boundedBody(request: Request, limit: number) {
  const size = Number(request.headers.get('Content-Length'));
  if (!Number.isSafeInteger(size) || size <= 0 || size > limit) return null;
  const bytes = await request.arrayBuffer();
  return bytes.byteLength === size ? bytes : null;
}

// A single private library. No plaintext recipe, filename, or client key reaches SQLite.
export class Library extends DurableObject<Env> {
  private sql = this.ctx.storage.sql;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql.exec('CREATE TABLE IF NOT EXISTS chunks (id TEXT PRIMARY KEY, payload BLOB NOT NULL, created INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS snapshots (slot INTEGER PRIMARY KEY, head TEXT NOT NULL)');
  }

  private current(): Head | null {
    const row = this.sql.exec('SELECT head FROM snapshots WHERE slot=1').toArray()[0];
    return row ? JSON.parse(String(row.head)) : null;
  }

  async fetch(request: Request): Promise<Response> {
    const { pathname, searchParams } = new URL(request.url);
    if (pathname === '/head' && request.method === 'GET') return Response.json(this.current());
    if (pathname === '/chunk') {
      const id = searchParams.get('id') ?? '';
      if (!partName.test(id)) return failed(400);
      if (request.method === 'GET') {
        const row = this.sql.exec('SELECT payload FROM chunks WHERE id=?', id).toArray()[0];
        return row ? new Response(row.payload as ArrayBuffer) : failed(404);
      }
      if (request.method === 'PUT') {
        const bytes = await boundedBody(request, MAX_PART);
        if (!bytes || bytes.byteLength <= 28) return failed(413);
        this.sql.exec('INSERT OR IGNORE INTO chunks VALUES (?,?,?)', id, bytes, Date.now());
        return new Response(null, { status: 204 });
      }
    }
    if (pathname !== '/commit' || request.method !== 'POST') return failed(404);
    const raw = await boundedBody(request, MAX_MANIFEST);
    if (!raw) return failed(413);
    let data;
    try {
      data = JSON.parse(new TextDecoder().decode(raw));
    } catch { return failed(400); }
    if (!Array.isArray(data?.parts) || !Array.isArray(data.files) || !data.parts.length) return failed(400);
    const ids = [...new Set([...data.parts, ...data.files])];
    if (ids.length > 20000 || !ids.every((id) => typeof id === 'string' && partName.test(id))) return failed(400);

    // Check revision and completeness, then publish atomically. Interrupted uploads
    // never replace the last successful snapshot. Keep the prior snapshot as well.
    return this.ctx.storage.transactionSync(() => {
      const old = this.current();
      if (data.base !== (old?.version ?? null)) return failed(409);
      const row = this.sql.exec(
        'SELECT count(*) AS n, sum(length(payload)) AS size FROM chunks WHERE id IN (SELECT value FROM json_each(?))',
        JSON.stringify(ids),
      ).one();
      if (row.n !== ids.length) return failed(422);
      const head: Head = { version: crypto.randomUUID(), updatedAt: Date.now(), bytes: Number(row.size), parts: data.parts, files: data.files };
      if (old) this.sql.exec('INSERT OR REPLACE INTO snapshots VALUES (2,?)', JSON.stringify(old));
      this.sql.exec('INSERT OR REPLACE INTO snapshots VALUES (1,?)', JSON.stringify(head));
      this.sql.exec(`DELETE FROM chunks WHERE created < ? AND id NOT IN (
        SELECT value FROM snapshots, json_each(head, '$.parts')
        UNION SELECT value FROM snapshots, json_each(head, '$.files'))`, Date.now() - 3600000);
      return Response.json(head);
    });
  }
}

export default {
  async fetch(request: Request, env: Env) {
    if (!env.APP_ORIGIN || request.headers.get('Origin') !== env.APP_ORIGIN) return failed(403);
    const headers = {
      'Access-Control-Allow-Origin': env.APP_ORIGIN,
      'Access-Control-Allow-Methods': 'GET,PUT,POST',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Cache-Control': 'no-store',
      Vary: 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    const token = request.headers.get('Authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
    if (token && env.ACCESS_HASH) {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
      const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
      if (hex === env.ACCESS_HASH) {
        try {
          const library = env.LIBRARY.jurisdiction('eu').getByName('private-v1');
          const result = await library.fetch(request);
          return new Response(result.body, { status: result.status, headers: { ...headers, 'Content-Type': result.headers.get('Content-Type') || 'application/octet-stream' } });
        } catch { return new Response(null, { status: 503, headers }); }
      }
    }
    return new Response(null, { status: 401, headers });
  },
};
