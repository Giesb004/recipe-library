import type { CoverCredit } from '../types';

export function licenseLink(license: string): string | undefined {
  if (license === 'Pixabay') return 'https://pixabay.com/service/license-summary/';
  if (license === 'CC0') return 'https://creativecommons.org/publicdomain/zero/1.0/';
  const match = /^CC (BY|BY-SA) (2\.0|2\.5|3\.0|4\.0)$/.exec(license);
  if (!match) return undefined;
  return 'https://creativecommons.org/licenses/' + match[1].toLowerCase() + '/' + match[2] + '/';
}

export function trustedUrl(value: unknown, hosts: string[], prefix: string): URL | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.port &&
        hosts.includes(url.hostname) && url.pathname.startsWith(prefix)) return url;
  } catch {
    // Invalid URL.
  }
}

export function normalizeCoverCredit(value: unknown): CoverCredit | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { title, artist, sourceUrl, license } = value as Partial<CoverCredit>;
  if (typeof title !== 'string' || !title.trim() || title.length > 500) return undefined;
  if (typeof artist !== 'string' || artist.length > 500) return undefined;
  const url = license === 'Pixabay'
    ? trustedUrl(sourceUrl, ['pixabay.com'], '/')
    : trustedUrl(sourceUrl, ['commons.wikimedia.org'], '/wiki/File:');
  if (!url || typeof license !== 'string' || !licenseLink(license)) return undefined;
  if (license !== 'CC0' && !artist.trim()) return undefined;
  return { title: title.trim(), artist: artist.trim(), sourceUrl: url.href, license };
}
