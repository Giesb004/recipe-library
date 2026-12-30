import { ImagePlus, Loader2, Search } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { saveImage } from '../db/repo';
import { toUserMessage } from '../lib/errors';
import { ACCEPT_ATTRIBUTE, validateImageFile } from '../lib/image';
import { downloadPhoto, photoQuery, searchPhotos, type PhotoMatch, type PhotoPage } from '../lib/photoSearch';
import type { CoverCredit, RecipeLanguage } from '../types';
import { Dialog } from './Dialog';
import { Button, Notice } from './ui';

export function CoverSearchDialog({ title, language, onClose, onSelect }: {
  title: string;
  language: RecipeLanguage | null;
  onClose: () => void;
  /** Without a credit the photo is the user's own. */
  onSelect: (imageId: string, credit?: CoverCredit) => void;
}) {
  const [query, setQuery] = useState(() => photoQuery(title));
  const [results, setResults] = useState<(PhotoPage & { page: number; asked: string }) | null>(null);
  const [searching, setSearching] = useState(false);
  const [selecting, setSelecting] = useState<string | null>(null);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const start = () => {
    request.current?.abort();
    request.current = new AbortController();
    setError('');
    return request.current.signal;
  };

  const search = useCallback(async (term: string, page = 1) => {
    const text = term.trim();
    if (text.length < 2) return;
    const signal = start();
    if (page === 1) setResults(null);
    if (!navigator.onLine) {
      setError('Je bent offline. Maak verbinding met internet om foto’s te zoeken.');
      return;
    }
    setSearching(true);
    try {
      const found = await searchPhotos(text, page, language, signal);
      if (signal.aborted) return;
      setResults((previous) => {
        const known = page > 1 && previous ? previous.photos : [];
        const urls = new Set(known.map((photo) => photo.credit.sourceUrl));
        return { ...found, photos: [...known, ...found.photos.filter((photo) => !urls.has(photo.credit.sourceUrl))], page, asked: text };
      });
    } catch (err) {
      if (!signal.aborted) setError(toUserMessage(err, 'Zoeken naar foto’s is niet gelukt. Controleer je verbinding en probeer het opnieuw.'));
    } finally {
      if (!signal.aborted) setSearching(false);
    }
  }, [language]);

  useEffect(() => {
    const timer = window.setTimeout(() => void search(photoQuery(title)), 0);
    return () => {
      window.clearTimeout(timer);
      request.current?.abort();
    };
  }, [search, title]);

  const store = async (key: string, load: (signal: AbortSignal) => Promise<File>, credit?: CoverCredit) => {
    const signal = start();
    setSearching(false);
    setSelecting(key);
    try {
      const imageId = await saveImage(await load(signal));
      if (!signal.aborted) onSelect(imageId, credit);
    } catch (err) {
      if (!signal.aborted) setError(toUserMessage(err, 'Deze foto kon niet worden opgeslagen. Probeer een andere.'));
    } finally {
      if (!signal.aborted) setSelecting(null);
    }
  };
  const choose = (photo: PhotoMatch) => store(photo.credit.sourceUrl, (signal) => downloadPhoto(photo, signal), photo.credit);
  const chooseOwn = (file: File | undefined) => {
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    const problem = validateImageFile(file);
    if (problem) setError(problem);
    else void store('own', () => Promise.resolve(file));
  };

  return (
    <Dialog open onClose={onClose} title="Foto kiezen" size="lg">
      <form className="flex gap-2" onSubmit={(event) => {
        event.preventDefault();
        void search(query);
      }}>
        <input className="field h-11 flex-1" type="search" aria-label="Zoek een foto" placeholder="Bijv. tomatensoep" maxLength={100} value={query} onChange={(event) => setQuery(event.target.value)} />
        <Button type="submit" variant="primary" icon={<Search className="size-4" />} loading={searching && !results} disabled={query.trim().length < 2 || selecting !== null}>
          Zoeken
        </Button>
      </form>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3">
        <input ref={fileRef} type="file" accept={ACCEPT_ATTRIBUTE} aria-label="Bestand met eigen foto" className="sr-only" tabIndex={-1} onChange={(event) => chooseOwn(event.target.files?.[0])} />
        <Button size="sm" variant="ghost" className="-ml-3 text-accent" icon={<ImagePlus className="size-4" />} loading={selecting === 'own'} disabled={selecting !== null} onClick={() => fileRef.current?.click()}>
          Eigen foto gebruiken
        </Button>
        {results && (
          <p className="text-[13px] text-ink-3">
            Foto’s van{' '}
            <a className="font-bold underline underline-offset-2" target="_blank" rel="noreferrer" href={results.source === 'pixabay' ? 'https://pixabay.com/' : 'https://commons.wikimedia.org'}>
              {results.source === 'pixabay' ? 'Pixabay' : 'Wikimedia Commons'}
            </a>
          </p>
        )}
      </div>
      {error && <div className="mt-3"><Notice tone="warn">{error}</Notice></div>}
      {searching && !results && (
        <div role="status" className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          <span className="sr-only">Foto’s zoeken…</span>
          {Array.from({ length: 6 }, (_, i) => <div key={i} className="aspect-square animate-pulse rounded-2xl bg-surface-2" />)}
        </div>
      )}
      {results && results.photos.length > 0 && results.query !== results.asked && (
        <p className="mt-2 text-[14px] text-ink-2">Niets gevonden voor “{results.asked}”. Dit zijn foto’s voor “{results.query}”.</p>
      )}
      {results?.photos.length === 0 && (
        <p className="mt-3 text-[14px] text-ink-2">Geen foto’s gevonden. Probeer een kortere of Engelse zoekterm, zoals “soep” of “soup”.</p>
      )}
      {results && results.photos.length > 0 && (
        <>
          <ul className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3" aria-label="Gevonden foto’s">
            {results.photos.map((photo) => (
              <li key={photo.credit.sourceUrl}>
                <button
                  type="button"
                  aria-label={'Gebruik foto: ' + photo.credit.title}
                  className="group relative block aspect-square w-full overflow-hidden rounded-2xl bg-surface-2 disabled:opacity-60"
                  disabled={selecting !== null}
                  onClick={() => void choose(photo)}
                >
                  <img src={photo.thumbnail} alt="" className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                  <span className="absolute inset-x-0 bottom-0 truncate bg-linear-to-t from-black/70 to-transparent px-2.5 pt-6 pb-1.5 text-left text-[11px] font-semibold text-white">
                    {photo.credit.artist}
                  </span>
                  {selecting === photo.credit.sourceUrl && (
                    <span role="status" className="absolute inset-0 grid place-items-center bg-black/45 text-white">
                      <Loader2 className="size-7 animate-spin" aria-hidden />
                      <span className="sr-only">Foto opslaan…</span>
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
          {results.more && (
            <Button className="mt-4 w-full" loading={searching} disabled={selecting !== null} onClick={() => void search(results.query, results.page + 1)}>
              Meer foto’s
            </Button>
          )}
        </>
      )}
    </Dialog>
  );
}
