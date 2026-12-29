import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, ClipboardPaste, Images, PenLine, ScanText, WifiOff, X } from 'lucide-react';
import { AiImport } from '../components/AiImport';
import { db } from '../db/db';
import { addImportDraft, deleteDraft, saveImage } from '../db/repo';
import { useFeedback } from '../components/feedback';
import { Button, IconButton, Notice, PageHeader, ProgressBar, Segmented, cx } from '../components/ui';
import { useOnline } from '../hooks/usePwa';
import { toUserMessage, UserFacingError } from '../lib/errors';
import { ACCEPT_ATTRIBUTE, validateImageFile } from '../lib/image';
import { createId } from '../lib/ids';
import { mergeOcrTexts } from '../lib/ocrMerge';
import { downloadOcrAssets, isOcrAvailableOffline, OCR_LANGUAGES, recognizeImages, type OcrLanguage, type OcrProgress } from '../lib/ocr';
import { parseRecipeText } from '../lib/recipeParser';
import { navigate, useRoute } from '../lib/router';
import { cleanChatText, isSharedLink, linkHint, parseSharedRecipe } from '../lib/chatRecipe';

type Tab = 'paste' | 'screenshots';
const PASTE_KEY = 'recipe-import-paste';
const OCR_TEXT_KEY = 'recipe-import-ocr-text';

function readSession(key: string): string {
  try {
    return sessionStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}
function writeSession(key: string, value: string) {
  try {
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
  } catch {
    // ignore
  }
}

async function startReview(text: string, source: 'paste' | 'shared' | 'ocr', coverFile: File | null = null): Promise<void> {
  if (source === 'paste' && isSharedLink(text)) throw new UserFacingError(linkHint);
  const markdown = source === 'paste' && /^(?:#{1,6}\s|\*\*|\p{Extended_Pictographic})/mu.test(text);
  const { recipe, warnings } = source === 'shared' ? parseSharedRecipe(text) : parseRecipeText(markdown ? cleanChatText(text) : text);
  if (coverFile) recipe.imageId = await saveImage(coverFile);
  await addImportDraft({ recipe, sourceText: text, warnings });
  navigate('/import/review', { replace: source === 'shared' });
}

function PendingImport() {
  const draft = useLiveQuery(() => db.drafts.get('import'), []);
  if (!draft) return null;
  return (
    <div className="mb-4">
      <Notice
        tone="info"
        action={
          <div className="flex gap-1">
            <Button size="sm" variant="ghost" onClick={() => void deleteDraft('import')}>
              Verwijderen
            </Button>
            <Button size="sm" variant="primary" onClick={() => navigate('/import/review')}>
              Verdergaan
            </Button>
          </div>
        }
      >
        Je hebt nog een import die niet is opgeslagen{draft.recipe.title ? `: “${draft.recipe.title}”` : ''}.
      </Notice>
    </div>
  );
}

function LinkInstructions() {
  const { toast } = useFeedback();
  const base = new URL('./', window.location.href).href;
  const prompt = `Geef me een klikbare Markdown-link met de tekst "Recept opslaan" voor de definitieve versie van dit recept. Gebruik ${base}#/import?text= gevolgd door het volledige recept, URL-gecodeerd en in de oorspronkelijke taal. Gebruik een titel, het aantal personen, de kopjes Ingrediënten en Bereiding, en zet elk ingrediënt en elke genummerde stap op een eigen regel. Codeer regeleinden als %0A en spaties als %20. Zet alleen het recept in de link.`;
  const [manualCopy, setManualCopy] = useState(!navigator.clipboard?.writeText);
  return (
    <details className="text-[14px] text-ink-2">
      <summary className="cursor-pointer py-2 font-medium">Opslaglink maken in ChatGPT</summary>
      <p className="mb-2">Plak deze opdracht in je receptchat. Open de link in de browser waarin je deze app gebruikt. Iedereen met de link kan het recept lezen.</p>
      {manualCopy ? (
        <textarea readOnly aria-label="Opdracht voor ChatGPT" className="field" rows={5} value={prompt} onFocus={(event) => event.target.select()} />
      ) : (
        <Button size="sm" onClick={() => void navigator.clipboard.writeText(prompt)
          .then(() => toast('Opdracht gekopieerd. Plak hem in ChatGPT.'))
          .catch(() => setManualCopy(true))}>
          Opdracht kopiëren
        </Button>
      )}
    </details>
  );
}

function PasteImport({ incoming, issue }: { incoming: string | null; issue: string | null }) {
  const [text, setText] = useState(() => readSession(PASTE_KEY));
  const [notice, setNotice] = useState(issue === 'long' ? 'Deel één recept tegelijk.' : issue ? 'Geen recepttekst ontvangen. Kopieer het antwoord en plak het hier.' : '');
  const [busy, setBusy] = useState(false);
  const { toast } = useFeedback();
  useEffect(() => writeSession(PASTE_KEY, text), [text]);

  useEffect(() => {
    if (incoming === null) return;
    // The effect can be replayed by React StrictMode. Start only after mount.
    const timer = window.setTimeout(() => {
      setBusy(true);
      startReview(incoming, 'shared')
        .catch((err: unknown) => {
          if (incoming.length <= 24000 && !isSharedLink(incoming)) setText(incoming);
          setNotice(toUserMessage(err, 'Het gedeelde recept kon niet worden geopend. Plak het hieronder.'));
          navigate('/import', { replace: true });
        })
        .finally(() => setBusy(false));
    }, 0);
    return () => clearTimeout(timer);
  }, [incoming]);

  const pasteFromClipboard = async (quick = false) => {
    setBusy(true);
    setNotice('');
    try {
      const clip = (await navigator.clipboard.readText()).trim();
      if (!clip) {
        setNotice('Kopieer eerst de recepttekst.');
      } else if (isSharedLink(clip)) {
        setNotice(linkHint);
      } else if (quick) {
        try {
          await startReview(clip, 'shared');
        } catch (error) {
          setText(clip);
          setNotice(toUserMessage(error, 'Controleer de geplakte tekst hieronder.'));
        }
      } else setText(clip);
    } catch {
      setNotice('Houd het veld hieronder ingedrukt, kies Plakken en tik daarna op Recept lezen.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(14rem,0.5fr)] lg:gap-6">
      <section className="card min-w-0 space-y-3.5 p-4 sm:p-6">
        <div>
          <label htmlFor="recipe-text" className="section-title block">Recepttekst</label>
          <p className="mt-1.5 text-[14px] text-ink-2">Plak de ingrediënten en stappen. Je controleert het recept voordat je het opslaat.</p>
        </div>
        {notice && <Notice tone="warn">{notice}</Notice>}
        <textarea
          id="recipe-text"
          className="field min-h-48 resize-y bg-canvas leading-relaxed sm:min-h-56"
          placeholder={'Pannenkoeken\n4 personen\n\nIngrediënten\n250 g bloem\n500 ml melk\n2 eieren\n\nBereiding\n1. Klop alles door elkaar…'}
          value={text}
          onChange={(e) => { setText(e.target.value); setNotice(''); }}
        />
        <div className="flex flex-wrap items-center gap-2">
          {typeof navigator.clipboard?.readText === 'function' && (
            <Button icon={<ClipboardPaste className="size-[18px]" />} onClick={() => void pasteFromClipboard()}>Plakken</Button>
          )}
          {text && <Button variant="ghost" onClick={() => setText('')}>Wissen</Button>}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3.5">
          {text.trim() && !busy && <AiImport source={text} />}
          <Button
            variant="primary"
            loading={busy}
            disabled={!text.trim()}
            icon={<ScanText className="size-5" />}
            onClick={() => {
              setBusy(true);
              startReview(text, 'paste')
                .then(() => writeSession(PASTE_KEY, ''))
                .catch((err: unknown) => toast(toUserMessage(err, 'De tekst kon niet worden gelezen. Je tekst is bewaard; probeer het opnieuw.'), 'error'))
                .finally(() => setBusy(false));
            }}
          >
            Recept lezen
          </Button>
        </div>
      </section>
      <aside className="space-y-3 rounded-2xl bg-accent-soft/70 p-4 sm:p-5">
        <h2 className="section-title text-[18px]">Uit ChatGPT</h2>
        <p className="text-[14px] text-ink-2">
          Kopieer een antwoord met een recept, of deel de geselecteerde tekst op Android met deze app.
        </p>
        {typeof navigator.clipboard?.readText === 'function' && (
          <Button variant="secondary" icon={<ClipboardPaste className="size-4" />} disabled={busy} onClick={() => void pasteFromClipboard(true)}>
            Plakken uit ChatGPT
          </Button>
        )}
        <LinkInstructions />
      </aside>
    </div>
  );
}

interface Shot {
  id: string;
  file: File;
  url: string;
}

function ScreenshotImport() {
  const [shots, setShots] = useState<Shot[]>([]);
  const [langs, setLangs] = useState<OcrLanguage[]>(['nld', 'eng']);
  const [progress, setProgress] = useState<OcrProgress | null>(null);
  const [text, setText] = useState(() => readSession(OCR_TEXT_KEY));
  const [info, setInfo] = useState<string | null>(null);
  const [failed, setFailed] = useState<number[]>([]);
  const [coverId, setCoverId] = useState<string | null>(null);
  const [offlineReady, setOfflineReady] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const online = useOnline();
  const abortRef = useRef<AbortController | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const shotsRef = useRef<Shot[]>([]);
  const { toast } = useFeedback();
  useEffect(() => {
    shotsRef.current = shots;
  }, [shots]);

  useEffect(() => writeSession(OCR_TEXT_KEY, text), [text]);
  useEffect(() => {
    void isOcrAvailableOffline(langs).then(setOfflineReady);
  }, [langs, progress]);
  // Release image memory when leaving the page.
  useEffect(
    () => () => {
      shotsRef.current.forEach((s) => URL.revokeObjectURL(s.url));
      abortRef.current?.abort();
    },
    [],
  );

  const addFiles = (files: FileList | null) => {
    if (!files) return;
    const accepted: Shot[] = [];
    const problems: string[] = [];
    for (const file of Array.from(files)) {
      const problem = validateImageFile(file);
      if (problem) problems.push(problem);
      else accepted.push({ id: createId(), file, url: URL.createObjectURL(file) });
    }
    if (problems.length) toast(problems.join(' '), 'error');
    setShots((s) => [...s, ...accepted]);
    if (fileRef.current) fileRef.current.value = '';
  };

  const remove = (id: string) => {
    setShots((s) => {
      const shot = s.find((x) => x.id === id);
      if (shot) URL.revokeObjectURL(shot.url);
      return s.filter((x) => x.id !== id);
    });
    if (coverId === id) setCoverId(null);
  };

  const move = (i: number, dir: -1 | 1) =>
    setShots((s) => {
      const n = [...s];
      [n[i], n[i + dir]] = [n[i + dir], n[i]];
      return n;
    });

  const run = async () => {
    const controller = new AbortController();
    abortRef.current = controller;
    setFailed([]);
    setInfo(null);
    setProgress({ index: 0, total: shots.length, overall: 0, status: 'Starten…' });
    try {
      const result = await recognizeImages(shots.map((s) => s.file), langs, setProgress, controller.signal);
      // The engine is loaded now; keep its files for offline use (served from the HTTP cache).
      if (navigator.onLine) void downloadOcrAssets(langs).catch(() => undefined);
      const merged = mergeOcrTexts(result.texts.filter((_, i) => !result.failed.includes(i)));
      setFailed(result.failed);
      if (!merged.text.trim()) {
        toast('Er is geen tekst gevonden. Zorg dat de recepttekst goed leesbaar is.', 'error');
      } else {
        setText(merged.text);
        setInfo(merged.removedLines > 0 ? `${merged.removedLines} dubbele ${merged.removedLines === 1 ? 'regel' : 'regels'} tussen de schermafbeeldingen verwijderd.` : null);
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) toast(toUserMessage(err, 'De tekstherkenning is mislukt. Probeer het opnieuw of plak de tekst.'), 'error');
    } finally {
      setProgress(null);
      abortRef.current = null;
    }
  };

  const proceed = async () => {
    setBusy(true);
    try {
      const cover = shots.find((s) => s.id === coverId)?.file ?? null;
      await startReview(text, 'ocr', cover);
      // Screenshots are not kept unless one was chosen as the cover image.
      shots.forEach((s) => URL.revokeObjectURL(s.url));
      setShots([]);
      setText('');
      writeSession(OCR_TEXT_KEY, '');
    } catch (err) {
      toast(toUserMessage(err, 'Het recept kon niet worden klaargezet. Je tekst is bewaard; probeer het opnieuw.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const running = progress !== null;

  return (
    <div className="card mx-auto max-w-3xl space-y-4 p-4 sm:mx-0 sm:p-6">
      <p className="text-[15px] text-ink-2">
        Kies foto’s of schermafbeeldingen van een geschreven recept, in leesvolgorde. Tekst lezen werkt na de eerste keer ook offline. Lezen met AI stuurt maximaal drie afbeeldingen naar Cloudflare.
      </p>

      {!online && offlineReady === false && (
        <Notice tone="warn" icon={<WifiOff className="size-5" aria-hidden />}>
          De tekstherkenning is nog niet gedownload voor offline gebruik. Maak één keer verbinding met internet of plak de tekst.
        </Notice>
      )}

      <input ref={fileRef} type="file" accept={ACCEPT_ATTRIBUTE} multiple aria-label="Foto’s van het recept" className="sr-only" tabIndex={-1} onChange={(e) => addFiles(e.target.files)} />

      {shots.length > 0 && (
        <ol className="space-y-2">
          {shots.map((shot, i) => (
            <li key={shot.id} className={cx('card flex items-center gap-3 p-2', failed.includes(i) && 'border-danger')}>
              <img src={shot.url} alt={`Afbeelding ${i + 1}`} className="h-20 w-14 shrink-0 rounded-lg bg-surface-2 object-cover object-top" />
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-medium">Afbeelding {i + 1}</p>
                <p className="truncate text-[13px] text-ink-3">{shot.file.name}</p>
                {failed.includes(i) && <p className="text-[13px] text-danger">Niet leesbaar</p>}
                <label className="mt-1 inline-flex cursor-pointer items-center gap-1.5 text-[13px] text-ink-2">
                  <input type="checkbox" className="accent-[var(--c-accent)]" checked={coverId === shot.id} onChange={() => setCoverId(coverId === shot.id ? null : shot.id)} disabled={running} />
                  Gebruiken als receptfoto
                </label>
              </div>
              <div className="flex flex-col">
                <IconButton label={`Afbeelding ${i + 1} omhoog`} size="sm" disabled={i === 0 || running} onClick={() => move(i, -1)}>
                  <ArrowUp className="size-4" />
                </IconButton>
                <IconButton label={`Afbeelding ${i + 1} omlaag`} size="sm" disabled={i === shots.length - 1 || running} onClick={() => move(i, 1)}>
                  <ArrowDown className="size-4" />
                </IconButton>
              </div>
              <IconButton label={`Afbeelding ${i + 1} verwijderen`} size="sm" disabled={running} onClick={() => remove(shot.id)}>
                <X className="size-4" />
              </IconButton>
            </li>
          ))}
        </ol>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button icon={<Images className="size-5" />} onClick={() => fileRef.current?.click()} disabled={running}>
          {shots.length ? 'Meer toevoegen' : 'Foto’s kiezen'}
        </Button>
        <fieldset className="flex items-center gap-3 text-[14px]">
          <legend className="sr-only">Talen voor herkenning</legend>
          {OCR_LANGUAGES.map((l) => (
            <label key={l.code} className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                className="size-4 accent-[var(--c-accent)]"
                checked={langs.includes(l.code)}
                disabled={running}
                onChange={() => setLangs((ls) => (ls.includes(l.code) ? ls.filter((x) => x !== l.code) : [...ls, l.code]))}
              />
              {l.label}
            </label>
          ))}
        </fieldset>
      </div>

      {shots.length > 0 && !running && (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" size="lg" icon={<ScanText className="size-5" />} disabled={!langs.length} onClick={() => void run()}>
            {text ? 'Tekst opnieuw lezen' : 'Tekst lezen'}
          </Button>
          <AiImport source={shots.map((shot) => shot.file)} cover={shots.find((shot) => shot.id === coverId)?.file} />
        </div>
      )}

      {running && progress && (
        <div className="card space-y-3 p-4" aria-live="polite">
          <div className="flex items-center justify-between text-[14px]">
            <span>
              {progress.status} {progress.total > 1 && `(afbeelding ${Math.min(progress.index + 1, progress.total)} van ${progress.total})`}
            </span>
            <span className="tabular-nums text-ink-3">{Math.round(progress.overall * 100)}%</span>
          </div>
          <ProgressBar value={progress.overall} label="Voortgang tekstherkenning" />
          <Button size="sm" variant="ghost" onClick={() => abortRef.current?.abort()}>
            Annuleren
          </Button>
        </div>
      )}

      {failed.length > 0 && !running && (
        <Notice tone="warn" icon={<AlertTriangle className="size-5" aria-hidden />}>
          {failed.length === 1 ? 'Eén afbeelding is' : `${failed.length} afbeeldingen zijn`} niet gelezen. Probeer een scherpere afbeelding of typ het ontbrekende deel hieronder.
        </Notice>
      )}

      {text && !running && (
        <div className="space-y-3 animate-fade-in">
          <label className="block">
            <span className="label">Herkende tekst: verbeter eventuele fouten</span>
            <textarea className="field min-h-[40dvh] font-mono text-[14px] leading-relaxed" value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          {info && <p className="text-[13px] text-ink-3">{info}</p>}
          <div className="flex justify-end">
            <Button variant="primary" size="lg" loading={busy} icon={<ScanText className="size-5" />} disabled={!text.trim()} onClick={() => void proceed()}>
              Recept lezen
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ImportPage() {
  const [tab, setTab] = useState<Tab>('paste');
  const { query } = useRoute();
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Recept toevoegen" />
      <PendingImport />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Segmented
          label="Manier van toevoegen"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'paste', label: 'Tekst plakken', icon: <ClipboardPaste className="size-4" aria-hidden /> },
            { value: 'screenshots', label: 'Foto’s', icon: <Images className="size-4" aria-hidden /> },
          ]}
        />
        <Button variant="secondary" icon={<PenLine className="size-[18px]" />} onClick={() => navigate('/new')}>
          Zelf schrijven
        </Button>
      </div>
      {/* Both stay mounted so switching tabs never discards input. */}
      <div hidden={tab !== 'paste'}>
        <PasteImport incoming={query.get('text')} issue={query.get('share')} />
      </div>
      <div hidden={tab !== 'screenshots'}>
        <ScreenshotImport />
      </div>
    </div>
  );
}
