import { licenseLink } from '../lib/coverCredit';
import type { CoverCredit } from '../types';

export function CoverAttribution({ credit }: { credit: CoverCredit }) {
  if (credit.license === 'Pexels') {
    return (
      <p className="px-3 py-2 text-[12px] leading-relaxed text-ink-2">
        <a className="underline underline-offset-2" href={credit.sourceUrl} target="_blank" rel="noreferrer">Foto van {credit.artist}</a>
        {' via '}
        <a className="underline underline-offset-2" href="https://www.pexels.com" target="_blank" rel="noreferrer">Pexels</a>
      </p>
    );
  }
  return (
    <p className="px-3 py-2 text-[12px] leading-relaxed text-ink-2">
      <a className="underline underline-offset-2" href={credit.sourceUrl} target="_blank" rel="noreferrer">{credit.title}</a>
      {credit.artist && <> door {credit.artist}</>}
      {' · '}
      <a className="underline underline-offset-2" href={licenseLink(credit.license)} target="_blank" rel="noreferrer">{credit.license}</a>
      {' · Wikimedia Commons · Verkleind'}
    </p>
  );
}
