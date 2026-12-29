import { deflateSync, inflateSync } from 'fflate';
import { UserFacingError } from './errors';
import { hashBytes } from './image';

const ORIGIN = 'https://recipe-library-storage.koengiesbers.workers.dev';
const encoder = new TextEncoder();
const PART_SIZE = 1024 * 1024;
type Bytes = Uint8Array<ArrayBuffer>;
export interface CloudHead {
  version: string;
  updatedAt: number;
  bytes: number;
  parts: string[];
  files: string[];
}

export function checkCloudCode(input: string) {
  const code = input.trim();
  if (!/^[\w-]{43}$/.test(code)) throw new UserFacingError('Kies het herstelbestand of plak de herstelcode van 43 tekens. De code voor AI is een andere.');
  return code;
}

export class CloudConflictError extends UserFacingError {
  constructor() {
    super('De cloudback-up is anders dan de laatste versie die deze app kent. Beide kopieën blijven bewaard. Kies Nu back-up maken om opnieuw te controleren, of houd de kopie op dit apparaat.');
  }
}

export async function cloudStorage(input: string) {
  const code = checkCloudCode(input);
  const domain = (purpose: string) => encoder.encode('recipe-cloud:v1:' + purpose + ':' + code);
  const token = await hashBytes(domain('token'));
  const material = await crypto.subtle.digest('SHA-256', domain('encryption'));
  const key = await crypto.subtle.importKey('raw', material, 'AES-GCM', false, ['encrypt', 'decrypt']);

  async function send(path: string, method = 'GET', body?: BodyInit) {
    const response = await fetch(ORIGIN + path, {
      method, body, headers: { Authorization: 'Bearer ' + token },
      credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(45000),
    });
    if (response.status === 401) throw new UserFacingError('Deze herstelcode wordt niet herkend. Controleer het herstelbestand.');
    if (response.status === 409) throw new CloudConflictError();
    if (response.status === 413) throw new UserFacingError('Deze upload is te groot. Je vorige cloudkopie is veilig.');
    if (!response.ok) throw new UserFacingError('De cloudopslag is niet beschikbaar of zit aan een limiet. Bewaar een ZIP-back-up en probeer het later opnieuw.');
    return response;
  }

  async function store(data: Uint8Array, existing: Set<string>) {
    const names: string[] = [];
    for (let start = 0; start < data.length; start += PART_SIZE) {
      const bytes = data.slice(start, start + PART_SIZE);
      // A private content identifier deduplicates repeated uploads, including retries.
      const id = await hashBytes(domain('chunk:' + await hashBytes(bytes)));
      names.push(id);
      if (existing.has(id)) continue;
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(id) }, key, bytes);
      await send('/chunk?id=' + id, 'PUT', new Blob([iv, encrypted]));
      existing.add(id);
    }
    return names;
  }

  async function read(names: string[]): Promise<Bytes> {
    const chunks: Bytes[] = [];
    for (const id of names) {
      if (!/^[0-9a-f]{64}$/.test(id)) throw new UserFacingError('Ongeldig cloudbestand.');
      const bytes = new Uint8Array(await (await send('/chunk?id=' + id)).arrayBuffer());
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: encoder.encode(id) }, key, bytes.slice(12));
      chunks.push(new Uint8Array(plain));
    }
    return new Uint8Array(await new Blob(chunks).arrayBuffer());
  }

  return {
    async head(): Promise<CloudHead | null> {
      return (await send('/head')).json();
    },
    store,
    read,
    async storeIndex(index: object, existing: Set<string>) {
      return store(deflateSync(encoder.encode(JSON.stringify(index))), existing);
    },
    async readIndex(head: CloudHead) {
      return JSON.parse(new TextDecoder().decode(inflateSync(await read(head.parts))));
    },
    async commit(base: string | null, parts: string[], files: string[]): Promise<CloudHead> {
      return (await send('/commit', 'POST', JSON.stringify({ base, parts, files }))).json();
    },
  };
}
