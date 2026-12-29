import { licenseLink, normalizeCoverCredit, trustedUrl } from './coverCredit';
import { UserFacingError } from './errors';
import { ACCEPTED_IMAGE_TYPES, validateImageFile } from './image';
import type { CoverCredit } from '../types';

const COMMONS = 'https://commons.wikimedia.org/w/api.php';
const IMAGE_HOSTS = ['thumb.wikimedia.org', 'upload.wikimedia.org'];
const MAX_THUMBNAIL_BYTES = 5 * 1024 * 1024;

export interface CoverMatch {
  credit: CoverCredit;
  thumbnail: string;
}

interface SearchResponse {
  error?: { code: string };
  query?: { pages?: {
    title: string;
    index?: number;
    imageinfo?: {
      mime: string;
      thumburl?: string;
      descriptionurl: string;
      extmetadata?: Record<string, { value: string }>;
    }[];
  }[] };
}

// MediaWiki encodes attribution as HTML. Extract text in an inert template.
function text(html = ''): string {
  const template = document.createElement('template');
  template.innerHTML = html;
  return template.content.textContent?.replace(/\s+/g, ' ').trim() ?? '';
}

function matches(data: SearchResponse): CoverMatch[] {
  const results: CoverMatch[] = [];
  for (const page of (data.query?.pages ?? []).slice().sort((a, b) => (a.index ?? 999) - (b.index ?? 999))) {
    const photo = page.imageinfo?.[0];
    const meta = photo?.extmetadata;
    if (!photo || !meta || text(meta.Restrictions?.value)) continue;
    if (!(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(photo.mime)) continue;
    const credit = normalizeCoverCredit({
      title: text(meta.ObjectName?.value) || page.title.replace(/^File:/, '').replace(/\.[^.]+$/, ''),
      artist: text(meta.Attribution?.value) || text(meta.Artist?.value),
      sourceUrl: photo.descriptionurl,
      license: text(meta.LicenseShortName?.value),
    });
    const thumbnail = trustedUrl(photo.thumburl, IMAGE_HOSTS, '/wikipedia/commons/');
    if (!credit || !thumbnail) continue;
    // Keep only licences whose label and actual licence page agree.
    const expected = new URL(licenseLink(credit.license)!);
    const declared = meta.LicenseUrl?.value
      .replace(/^http:/, 'https:')
      .replace(/\/deed(?:\.[\w-]+)?$/, '/')
      .replace(/\/?$/, '/');
    if (declared !== expected.href) continue;
    results.push({ credit, thumbnail: thumbnail.href });
    if (results.length === 9) break;
  }
  return results;
}

export async function searchCovers(query: string, signal: AbortSignal): Promise<CoverMatch[]> {
  const params = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: query.trim().slice(0, 120) + ' filetype:bitmap',
    gsrnamespace: '6',
    gsrlimit: '18',
    prop: 'imageinfo',
    iiprop: 'url|mime|extmetadata',
    iiurlwidth: '500',
    iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl|Attribution|ObjectName|Restrictions|Credit',
    format: 'json',
    formatversion: '2',
    origin: '*',
  });
  const request = async () => {
    const response = await fetch(COMMONS + '?' + params, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
      headers: { 'Api-User-Agent': 'Recipe Library (https://github.com/Giesb004/recipe-library)' },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    if (!response.ok) throw new UserFacingError('Zoeken naar foto’s werkt nu niet. Probeer het zo opnieuw.');
    return (await response.json()) as SearchResponse;
  };
  let data = await request();
  if (data.error?.code === 'cirrussearch-too-busy-error') {
    params.set('gsrwhat', 'text');
    data = await request();
  }
  if (data.error) throw new UserFacingError('Wikimedia Commons is druk. Probeer het zo opnieuw.');
  return matches(data);
}

export async function downloadCover(match: CoverMatch, signal: AbortSignal): Promise<File> {
  const response = await fetch(match.thumbnail, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
  });
  if (!response.ok || !response.body) throw new UserFacingError('Deze foto kon niet worden gedownload. Probeer een andere.');
  const reader = response.body.getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > MAX_THUMBNAIL_BYTES) {
        await reader.cancel();
        throw new UserFacingError('Deze foto is te groot. Probeer een andere.');
      }
      parts.push(new Uint8Array(part.value));
    }
  } finally {
    reader.releaseLock();
  }
  const file = new File(parts, match.credit.title, { type: response.headers.get('Content-Type')?.split(';')[0] });
  const problem = validateImageFile(file);
  if (problem) throw new UserFacingError(problem);
  return file;
}
