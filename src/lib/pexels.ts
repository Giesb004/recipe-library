import type { CoverCredit, RecipeLanguage } from '../types';
import { normalizeCoverCredit } from './coverCredit';
import { downloadCover, searchCovers, type CoverMatch } from './coverSearch';
import { UserFacingError } from './errors';
import { validateImageFile } from './image';

const WORKER = 'https://recipe-library-ai.koengiesbers.workers.dev/api/photos';

/** Shapes shared with worker/photos.ts. */
export interface PhotoResult {
  id: number;
  alt: string;
  artist: string;
  page: string;
  thumbnail: string;
  image: string;
}
export interface PhotoSearchResponse {
  photos: PhotoResult[];
  more: boolean;
}

export interface PhotoMatch extends CoverMatch {
  /** Pexels file to download through the Worker; absent for Wikimedia photos. */
  image?: string;
}
export interface PhotoPage {
  source: 'pexels' | 'wikimedia';
  photos: PhotoMatch[];
  more: boolean;
}

// Words that describe a recipe but say nothing about what is on the plate.
const FILLER = new Set((
  'de het een met en of van voor in uit op aan met zonder naar bij door zelfgemaakte huisgemaakte zelfgemaakt romige snelle snel makkelijke ' +
  'makkelijk simpele simpel eenvoudige lekkere lekkerste heerlijke gezonde beste klassieke traditionele echte ultieme favoriete recept mijn oma omas mama mamas ' +
  'the a an with and or of for from my best easy quick simple creamy homemade classic healthy perfect ultimate delicious favourite favorite recipe style'
).split(' '));

/** Turns a recipe title into a short search: "Romige pasta met zalm" → "pasta zalm". */
export function photoQuery(title: string): string {
  const words = title.replace(/\([^)]*\)/g, ' ').replace(/[’']/g, '').match(/[\p{L}\p{N}-]+/gu) ?? [];
  const useful = words.filter((word) => !FILLER.has(word.toLowerCase()) && !/^\d+$/.test(word));
  return (useful.length ? useful : words).slice(0, 3).join(' ').toLowerCase().slice(0, 120);
}

function toMatch(photo: PhotoResult): PhotoMatch[] {
  const credit: CoverCredit | undefined = normalizeCoverCredit({
    title: photo.alt.slice(0, 200) || 'Foto', artist: photo.artist, sourceUrl: photo.page, license: 'Pexels',
  });
  return credit ? [{ credit, thumbnail: photo.thumbnail, image: photo.image }] : [];
}

async function searchPexels(query: string, page: number, language: RecipeLanguage | null, signal: AbortSignal): Promise<PhotoPage> {
  const params = new URLSearchParams({ q: query, page: String(page), lang: language === 'en' ? 'en' : 'nl' });
  const response = await fetch(WORKER + '?' + params, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]), credentials: 'omit', referrerPolicy: 'no-referrer',
  });
  if (response.status === 429) throw new UserFacingError('Er is even te veel gezocht. Probeer het over een minuut opnieuw.');
  if (!response.ok) throw new Error('Photo search failed');
  const data = (await response.json()) as PhotoSearchResponse;
  return { source: 'pexels', photos: data.photos.flatMap(toMatch), more: data.more };
}

/** Searches Pexels, or Wikimedia Commons while the Worker has no Pexels key. */
export async function searchPhotos(query: string, page: number, language: RecipeLanguage | null, signal: AbortSignal): Promise<PhotoPage> {
  try {
    return await searchPexels(query, page, language, signal);
  } catch (error) {
    if (signal.aborted || page > 1 || error instanceof UserFacingError) throw error;
    return { source: 'wikimedia', photos: await searchCovers(query, signal), more: false };
  }
}

export async function downloadPhoto(match: PhotoMatch, signal: AbortSignal): Promise<File> {
  if (!match.image) return downloadCover(match, signal);
  const response = await fetch(WORKER + '/file?' + new URLSearchParams({ src: match.image }), {
    signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]), credentials: 'omit', referrerPolicy: 'no-referrer',
  });
  if (!response.ok) throw new UserFacingError('Deze foto kon niet worden gedownload. Probeer een andere.');
  const blob = await response.blob();
  const file = new File([blob], match.credit.title, { type: blob.type });
  const problem = validateImageFile(file);
  if (problem) throw new UserFacingError(problem);
  return file;
}
