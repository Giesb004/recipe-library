import { Search } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { saveImage } from '../db/repo';
import { downloadCover, searchCovers, type CoverMatch } from '../lib/coverSearch';
import { toUserMessage } from '../lib/errors';
import type { CoverCredit } from '../types';
import { Dialog } from './Dialog';
import { Button, Notice } from './ui';

export function CoverSearchDialog({ title, onClose, onSelect }: {
  title: string;
  onClose: () => void;
  onSelect: (imageId: string, credit: CoverCredit) => void;
}) {
  const [query, setQuery] = useState(title.trim().slice(0, 120));
  const [results, setResults] = useState<CoverMatch[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [selecting, setSelecting] = useState<string | null>(null);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);

  const search = useCallback(async (term: string) => {
    if (term.trim().length < 2) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setResults(null);
    setError('');
    if (!navigator.onLine) {
      setError('You are offline. Connect to the internet to search for photos.');
      return;
    }
    setSearching(true);
    try {
      const photos = await searchCovers(term, controller.signal);
      if (!controller.signal.aborted) setResults(photos);
    } catch (err) {
      if (!controller.signal.aborted) setError(toUserMessage(err, 'Could not search for photos. Check your connection and try again.'));
    } finally {
      if (!controller.signal.aborted) setSearching(false);
    }
  }, []);

  useEffect(() => {
    const start = window.setTimeout(() => void search(title), 0);
    return () => {
      window.clearTimeout(start);
      request.current?.abort();
    };
  }, [search, title]);

  const choose = async (photo: CoverMatch) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setError('');
    setSelecting(photo.credit.sourceUrl);
    try {
      const file = await downloadCover(photo, controller.signal);
      const imageId = await saveImage(file);
      if (!controller.signal.aborted) onSelect(imageId, photo.credit);
    } catch (err) {
      if (!controller.signal.aborted) setError(toUserMessage(err, 'Could not save this photo. Try a different one.'));
    } finally {
      if (!controller.signal.aborted) setSelecting(null);
    }
  };

  return (
    <Dialog open onClose={onClose} title="Find a cover photo" size="lg">
      <form className="flex items-end gap-2" onSubmit={(event) => {
        event.preventDefault();
        void search(query);
      }}>
        <label className="block min-w-0 flex-1">
          <span className="label">Search Wikimedia Commons</span>
          <input className="field h-11" type="search" maxLength={120} value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <Button type="submit" icon={<Search className="size-4" />} loading={searching} disabled={query.trim().length < 2 || selecting !== null}>
          Search
        </Button>
      </form>
      {error && <div className="mt-3"><Notice tone="warn">{error}</Notice></div>}
      {results?.length === 0 && (
        <p className="mt-3 text-[14px] text-ink-2">No photos found. Try a shorter search or an English dish name, such as “tomato soup”.</p>
      )}
      {results && results.length > 0 && (
        <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {results.map((photo) => (
            <li key={photo.credit.sourceUrl}>
              <button
                type="button"
                aria-label={'Use photo: ' + photo.credit.title}
                className="block w-full overflow-hidden rounded-xl border border-line bg-surface-2 text-left transition hover:border-accent focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60"
                disabled={selecting !== null}
                onClick={() => void choose(photo)}
              >
                <img src={photo.thumbnail} alt="" className="aspect-[4/3] w-full object-cover" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                <span className="block truncate px-2.5 pt-2 text-[14px] font-medium" title={photo.credit.title}>{photo.credit.title}</span>
                <span className="block truncate px-2.5 pb-2 text-[12px] text-ink-3">
                  {selecting === photo.credit.sourceUrl ? 'Saving photo…' : [photo.credit.artist, photo.credit.license].filter(Boolean).join(' · ')}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
