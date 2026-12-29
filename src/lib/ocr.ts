/**
 * Client-side OCR with Tesseract.js. The engine and language files are
 * served from this app's own origin and cached for offline use.
 */
import { relaxedSimd, simd } from 'wasm-feature-detect';
import { UserFacingError } from './errors';

export type OcrLanguage = 'nld' | 'eng';
export const OCR_LANGUAGES: { code: OcrLanguage; label: string }[] = [
  { code: 'nld', label: 'Nederlands' },
  { code: 'eng', label: 'Engels' },
];
export const OCR_CACHE = 'ocr-assets';

function abs(path: string): string {
  return new URL(`${import.meta.env.BASE_URL}${path}`, window.location.href).href;
}

const paths = {
  worker: () => abs('ocr/worker.min.js'),
  coreDir: () => abs('ocr/core'),
  langDir: () => abs('ocr/lang'),
};

async function coreFile(): Promise<string> {
  // Mirrors Tesseract.js' own selection for the LSTM-only engine.
  const name = (await relaxedSimd())
    ? 'tesseract-core-relaxedsimd-lstm.wasm.js'
    : (await simd())
      ? 'tesseract-core-simd-lstm.wasm.js'
      : 'tesseract-core-lstm.wasm.js';
  return `${paths.coreDir()}/${name}`;
}

export async function ocrAssetUrls(langs: OcrLanguage[]): Promise<string[]> {
  return [paths.worker(), await coreFile(), ...langs.map((l) => `${paths.langDir()}/${l}.traineddata.gz`)];
}

/** True when all files needed for OCR in these languages are in the offline cache. */
export async function isOcrAvailableOffline(langs: OcrLanguage[]): Promise<boolean> {
  if (!('caches' in window)) return false;
  try {
    const cache = await caches.open(OCR_CACHE);
    const urls = await ocrAssetUrls(langs);
    const hits = await Promise.all(urls.map((u) => cache.match(u)));
    return hits.every(Boolean);
  } catch {
    return false;
  }
}

/** Downloads the OCR engine and language files into the offline cache. */
export async function downloadOcrAssets(langs: OcrLanguage[], onProgress?: (done: number, total: number) => void): Promise<void> {
  if (!('caches' in window)) throw new UserFacingError('Deze browser kan geen bestanden bewaren voor offline gebruik.');
  const cache = await caches.open(OCR_CACHE);
  const urls = await ocrAssetUrls(langs);
  let done = 0;
  onProgress?.(done, urls.length);
  for (const url of urls) {
    if (!(await cache.match(url))) {
      let response: Response;
      try {
        response = await fetch(url, { cache: 'no-cache' });
      } catch {
        throw new UserFacingError('De tekstherkenning kon niet worden gedownload. Maak verbinding met internet en probeer het opnieuw.');
      }
      if (!response.ok) throw new UserFacingError('De tekstherkenning kon niet worden gedownload. Probeer het later opnieuw.');
      try {
        await cache.put(url, response);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'QuotaExceededError') {
          throw new UserFacingError('Er is te weinig ruimte om de tekstherkenning offline te bewaren.');
        }
        throw err;
      }
    }
    done++;
    onProgress?.(done, urls.length);
  }
}

export async function removeOcrAssets(): Promise<void> {
  if ('caches' in window) await caches.delete(OCR_CACHE);
}

export interface OcrProgress {
  /** Index of the image being processed. */
  index: number;
  total: number;
  /** 0–1 progress of the whole batch. */
  overall: number;
  status: string;
}

export interface OcrResult {
  texts: string[];
  /** Indices of images that failed; their text is empty. */
  failed: number[];
}

function describeStatus(status: string): string {
  if (status.includes('loading tesseract core')) return 'Tekstherkenning laden…';
  if (status.includes('loading language')) return 'Taalbestanden laden…';
  if (status.includes('initializ')) return 'Voorbereiden…';
  if (status.includes('recognizing')) return 'Tekst lezen…';
  return 'Working…';
}

/**
 * Runs OCR on the images in order with a single worker, which is always
 * terminated afterwards to release memory.
 */
export async function recognizeImages(
  images: Blob[],
  langs: OcrLanguage[],
  onProgress: (p: OcrProgress) => void,
  signal?: AbortSignal,
): Promise<OcrResult> {
  if (!langs.length) throw new UserFacingError('Kies minstens één taal.');
  const total = images.length;
  let index = 0;
  const { createWorker, OEM } = await import('tesseract.js');

  let worker: Awaited<ReturnType<typeof createWorker>> | null = null;
  const abort = () => {
    void worker?.terminate();
  };
  signal?.addEventListener('abort', abort);

  try {
    try {
      worker = await createWorker(langs, OEM.LSTM_ONLY, {
        workerPath: paths.worker(),
        corePath: paths.coreDir(),
        langPath: paths.langDir(),
        gzip: true,
        workerBlobURL: false,
        cacheMethod: 'none',
        logger: (m: { status: string; progress: number }) => {
          const p = typeof m.progress === 'number' ? m.progress : 0;
          const recognizing = m.status.includes('recognizing');
          onProgress({
            index,
            total,
            overall: recognizing ? (index + p) / total : index / total,
            status: describeStatus(m.status),
          });
        },
      });
    } catch {
      if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
      const offline = typeof navigator !== 'undefined' && !navigator.onLine;
      throw new UserFacingError(
        offline
          ? 'Tekstherkenning werkt nog niet offline. Maak één keer verbinding met internet of download het bij Instellingen → Offline tekstherkenning.'
          : 'De tekstherkenning kon niet starten. Controleer je verbinding en probeer het opnieuw.',
      );
    }

    const texts: string[] = [];
    const failed: number[] = [];
    for (index = 0; index < total; index++) {
      if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
      onProgress({ index, total, overall: index / total, status: 'Tekst lezen…' });
      try {
        const result = await worker.recognize(images[index]);
        texts.push(result.data.text ?? '');
      } catch {
        if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
        texts.push('');
        failed.push(index);
      }
    }
    onProgress({ index: total - 1, total, overall: 1, status: 'Done' });
    return { texts, failed };
  } finally {
    signal?.removeEventListener('abort', abort);
    if (worker) await worker.terminate().catch(() => undefined);
  }
}
