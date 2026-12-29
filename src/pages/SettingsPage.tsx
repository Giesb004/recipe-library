import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  CloudDownload,
  CloudUpload,
  Download,
  HardDrive,
  Info,
  Monitor,
  Moon,
  Pencil,
  ScanText,
  Share,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { CloudSettings } from '../components/CloudBackup';
import { db } from '../db/db';
import {
  deleteCategory,
  exportBackup,
  inspectBackupFile,
  markBackupDone,
  renameCategory,
  resetAllData,
  restoreMerge,
  restoreReplace,
  type RestoreSummary,
} from '../db/repo';
import { Dialog } from '../components/Dialog';
import { useFeedback } from '../components/feedback';
import { Button, IconButton, Notice, PageHeader, ProgressBar, Segmented, Toggle } from '../components/ui';
import { useInstallPrompt, detectPlatform, useOnline } from '../hooks/usePwa';
import { useSetting } from '../hooks/useSetting';
import { useTheme } from '../hooks/useTheme';
import type { ConflictPolicy, ValidatedBackup } from '../lib/backup';
import { BackupError } from '../lib/backup';
import { downloadBlob } from '../lib/download';
import { toUserMessage } from '../lib/errors';
import { downloadOcrAssets, isOcrAvailableOffline, removeOcrAssets } from '../lib/ocr';
import { Link, useRoute } from '../lib/router';
import { formatBytes, getStorageInfo, recipeSizeEstimate, requestPersistentStorage, type StorageInfo } from '../lib/storage';
import type { ThemePreference } from '../types';

function Section({ id, title, icon, children }: { id?: string; title: string; icon: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-5 p-4 sm:p-5 lg:px-6" aria-labelledby={id ? `${id}-title` : undefined}>
      <h3 id={id ? `${id}-title` : undefined} className="mb-3.5 flex items-center gap-2.5 text-[16px] font-extrabold tracking-tight sm:text-[17px]">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent [&>svg]:size-[17px]" aria-hidden>{icon}</span>
        {title}
      </h3>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

const SETTINGS_GROUPS = {
  preferences: 'Voorkeuren',
  data: 'Gegevens en opslag',
  recipes: 'Importeren en categorieën',
  app: 'App',
} as const;

function SettingsGroup({ id, children }: { id: keyof typeof SETTINGS_GROUPS; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-5" aria-labelledby={id + '-heading'}>
      <h2 id={id + '-heading'} className="section-title mb-3">{SETTINGS_GROUPS[id]}</h2>
      <div className="card divide-y divide-line">{children}</div>
    </section>
  );
}

function StorageSection() {
  const [info, setInfo] = useState<StorageInfo | null>(null);
  const library = useLiveQuery(async () => {
    const count = await db.recipes.count();
    const sample = await db.recipes.orderBy('createdAt').reverse().limit(100).toArray();
    const ids = new Set(sample.flatMap((recipe) => recipe.imageId ? [recipe.imageId] : []));
    const images = await db.images.bulkGet([...ids]);
    return { count, sampleCount: sample.length, estimate: recipeSizeEstimate(sample, images.map((image) => image?.size ?? 0)) };
  }, []);
  const { toast } = useFeedback();
  const refresh = useCallback(() => void getStorageInfo().then(setInfo), []);
  useEffect(refresh, [refresh]);
  const pct = info?.usage !== null && info?.quota ? (info.usage as number) / info.quota : null;
  return (
    <Section id="storage" title="Opslag op dit apparaat" icon={<HardDrive className="size-5" />}>
      {library && (
        <div className="space-y-1">
          <p className="text-[15px] font-medium">{library.count.toLocaleString('nl-NL')} {library.count === 1 ? 'recept' : 'recepten'} opgeslagen</p>
          {library.estimate && (
            <p className="text-[14px] text-ink-2">
              1.000 vergelijkbare recepten nemen ongeveer <strong>{formatBytes(library.estimate.perThousand)}</strong>
              {library.estimate.textPerThousand !== library.estimate.perThousand && (
                <> ({formatBytes(library.estimate.textPerThousand)} zonder foto’s)</>
              )} in. Berekend op basis van {library.sampleCount === 1 ? 'één recept' : 'je laatste ' + library.sampleCount + ' recepten'}, zonder extra ruimte voor de database.
            </p>
          )}
          <p className="text-[13px] text-ink-3">Er is geen vast maximum. De ruimte hangt af van je browser en apparaat.</p>
        </div>
      )}
      {info && !info.supported ? (
        <p className="text-[14px] text-ink-2">Deze browser geeft geen informatie over de opslag.</p>
      ) : (
        <>
          <div>
            <div className="mb-1.5 flex justify-between text-[14px]">
              <span className="text-ink-2">Gebruikte browseropslag</span>
              <span className="font-medium tabular-nums">
                {formatBytes(info?.usage ?? null)}
                {info?.quota ? <span className="text-ink-3"> van {formatBytes(info.quota)}</span> : null}
              </span>
            </div>
            {pct !== null && <ProgressBar value={pct} label="Gebruikte opslag" />}
          </div>
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-[15px]">Blijvende opslag</p>
              <p className="text-[13px] text-ink-3">
                {info?.persisted === true
                  ? 'Aan: de browser wist deze gegevens niet vanzelf als de ruimte opraakt.'
                  : info?.persisted === false
                    ? 'Uit: de browser kan gegevens wissen als de ruimte opraakt.'
                    : 'Onbekend in deze browser.'}
              </p>
            </div>
            {info?.persisted === false && (
              <Button
                size="sm"
                onClick={() =>
                  void requestPersistentStorage().then((ok) => {
                    toast(ok ? 'Blijvende opslag staat aan' : 'De browser staat blijvende opslag niet toe. De app installeren kan helpen.', ok ? 'success' : 'info');
                    refresh();
                  })
                }
              >
                Aanzetten
              </Button>
            )}
            {info?.persisted === true && <ShieldCheck className="size-6 shrink-0 text-accent" aria-label="Aan" />}
          </div>
        </>
      )}
      <Notice tone="info" icon={<Info className="size-5" aria-hidden />}>
        Als je sitegegevens wist of je telefoon kwijtraakt, ben je de recepten op dit apparaat kwijt. Bewaar ook een ZIP-back-up als cloudback-up aanstaat.
      </Notice>
    </Section>
  );
}

function RestoreDialog({ backup, onClose }: { backup: ValidatedBackup | null; onClose: () => void }) {
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [policy, setPolicy] = useState<ConflictPolicy>('keep-newer');
  const [busy, setBusy] = useState(false);
  const { toast, confirm } = useFeedback();
  const existingCount = useLiveQuery(() => db.recipes.count(), []);

  if (!backup) return null;
  const c = backup.content;

  const run = async () => {
    if (mode === 'replace') {
      const ok = await confirm({
        title: 'Alle gegevens vervangen?',
        message: `Alle recepten (${existingCount ?? 0}), planning en boodschappen op dit apparaat worden vervangen door de back-up. Dit kun je niet ongedaan maken.`,
        confirmLabel: 'Alles vervangen',
        danger: true,
        requireText: 'VERVANG',
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const summary: RestoreSummary = mode === 'replace' ? await restoreReplace(backup) : await restoreMerge(backup, policy);
      const parts = [
        `${summary.recipesAdded} toegevoegd`,
        summary.recipesUpdated ? `${summary.recipesUpdated} bijgewerkt` : '',
        summary.recipesCopied ? `${summary.recipesCopied} als kopie bewaard` : '',
        summary.recipesSkipped ? `${summary.recipesSkipped} overgeslagen` : '',
      ].filter(Boolean);
      toast(`Back-up teruggezet: ${parts.join(', ')}.`);
      onClose();
    } catch (err) {
      toast(toUserMessage(err, 'De back-up kon niet worden teruggezet. Er is niets gewijzigd.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Back-up terugzetten"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Annuleren
          </Button>
          <Button variant={mode === 'replace' ? 'danger' : 'primary'} loading={busy} onClick={() => void run()}>
            {mode === 'replace' ? 'Gegevens vervangen' : 'Back-up samenvoegen'}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-[15px]">
        <div className="rounded-xl bg-surface-2 px-4 py-3">
          <p className="font-medium">Back-up van {new Date(backup.manifest.createdAt).toLocaleString('nl-NL')}</p>
          <p className="text-[14px] text-ink-2">
            Recepten: {c.recipes.length} · Foto’s: {c.images.length} · Gepland: {c.mealPlan.length} · Boodschappen: {c.shoppingItems.length}
          </p>
        </div>
        {backup.warnings.length > 0 && (
          <Notice tone="warn">
            <ul className="list-disc pl-4">
              {Array.from(new Set(backup.warnings)).map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </Notice>
        )}
        <fieldset className="space-y-2">
          <legend className="label">Hoe wil je de back-up terugzetten?</legend>
          <label className="flex cursor-pointer gap-3 rounded-xl border border-line p-3 has-[:checked]:border-accent">
            <input type="radio" name="restore-mode" className="mt-1 accent-[var(--c-accent)]" checked={mode === 'merge'} onChange={() => setMode('merge')} />
            <span>
              <span className="block font-medium">Samenvoegen met wat er al staat</span>
              <span className="block text-[14px] text-ink-2">Voegt toe wat ontbreekt. Er wordt niets verwijderd.</span>
            </span>
          </label>
          <label className="flex cursor-pointer gap-3 rounded-xl border border-line p-3 has-[:checked]:border-danger">
            <input type="radio" name="restore-mode" className="mt-1 accent-[var(--c-danger)]" checked={mode === 'replace'} onChange={() => setMode('replace')} />
            <span>
              <span className="block font-medium">Alles vervangen</span>
              <span className="block text-[14px] text-ink-2">Verwijdert alles op dit apparaat en zet de back-up exact terug.</span>
            </span>
          </label>
        </fieldset>
        {mode === 'merge' && (
          <label className="block">
            <span className="label">Als een recept op beide plekken staat</span>
            <select className="field h-11" value={policy} onChange={(e) => setPolicy(e.target.value as ConflictPolicy)}>
              <option value="keep-newer">Bewaar de laatst bewerkte versie</option>
              <option value="keep-existing">Bewaar de versie op dit apparaat</option>
              <option value="keep-both">Bewaar allebei (de back-up als kopie)</option>
            </select>
            <span className="mt-1 block text-[13px] text-ink-3">Recepten die gelijk zijn, worden overgeslagen.</span>
          </label>
        )}
      </div>
    </Dialog>
  );
}

function BackupSection() {
  const [lastBackupAt] = useSetting<number | null>('lastBackupAt', null);
  const [reminder, setReminder] = useSetting<'monthly' | 'off'>('backupReminder', 'monthly');
  const [busy, setBusy] = useState<'export' | 'share' | 'import' | null>(null);
  const [pending, setPending] = useState<ValidatedBackup | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const { toast } = useFeedback();
  const canShareFiles = typeof navigator.canShare === 'function' && navigator.canShare({ files: [new File([''], 'test.zip', { type: 'application/zip' })] });

  const doExport = async (share: boolean) => {
    setBusy(share ? 'share' : 'export');
    try {
      const { blob, fileName, recipeCount } = await exportBackup(__APP_VERSION__);
      if (share) {
        const file = new File([blob], fileName, { type: 'application/zip' });
        try {
          await navigator.share({ files: [file], title: 'Back-up van Receptenboek' });
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          throw err;
        }
      } else {
        downloadBlob(blob, fileName);
      }
      await markBackupDone();
      toast(`Back-up gemaakt met ${recipeCount} ${recipeCount === 1 ? 'recept' : 'recepten'}.`);
    } catch (err) {
      toast(toUserMessage(err, 'De back-up kon niet worden gemaakt. Probeer het opnieuw.'), 'error');
    } finally {
      setBusy(null);
    }
  };

  const onFile = async (file: File | undefined) => {
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    setBusy('import');
    try {
      setPending(await inspectBackupFile(file));
    } catch (err) {
      toast(err instanceof BackupError ? err.message : toUserMessage(err, 'Dit bestand kon niet als back-up worden gelezen.'), 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Section id="backup" title="Back-up maken en terugzetten" icon={<CloudDownload className="size-5" />}>
      <p className="text-[14px] text-ink-2">
        Een back-up is één ZIP-bestand met al je recepten, foto’s, planning, boodschappen en kookvoortgang. Bewaar het in de cloud of op je computer.
      </p>
      <p className="text-[14px]">
        Laatste back-up:{' '}
        <strong className="font-medium">{lastBackupAt ? new Date(lastBackupAt).toLocaleString('nl-NL', { dateStyle: 'long', timeStyle: 'short' }) : 'nog nooit'}</strong>
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" icon={<Download className="size-5" />} loading={busy === 'export'} disabled={busy !== null} onClick={() => void doExport(false)}>
          Back-up downloaden
        </Button>
        {canShareFiles && (
          <Button icon={<Share className="size-5" />} loading={busy === 'share'} disabled={busy !== null} onClick={() => void doExport(true)}>
            Bewaren in Bestanden…
          </Button>
        )}
        <Button icon={<CloudUpload className="size-5" />} loading={busy === 'import'} disabled={busy !== null} onClick={() => fileRef.current?.click()}>
          Terugzetten uit bestand
        </Button>
        <input ref={fileRef} type="file" accept=".zip,application/zip" aria-label="ZIP-bestand met back-up" className="sr-only" tabIndex={-1} onChange={(e) => void onFile(e.target.files?.[0])} />
      </div>
      <Toggle
        label="Maandelijkse herinnering"
        description="Laat het weten als je laatste back-up meer dan een maand oud is."
        checked={reminder === 'monthly'}
        onChange={(v) => void setReminder(v ? 'monthly' : 'off')}
      />
      <RestoreDialog backup={pending} onClose={() => setPending(null)} />
    </Section>
  );
}

function OcrSection() {
  const [ready, setReady] = useState<boolean | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const online = useOnline();
  const { toast } = useFeedback();
  const refresh = useCallback(() => void isOcrAvailableOffline(['nld', 'eng']).then(setReady), []);
  useEffect(refresh, [refresh]);

  return (
    <Section id="ocr" title="Offline tekstherkenning" icon={<ScanText className="size-5" />}>
      <p className="text-[14px] text-ink-2">
        Om tekst uit foto’s te lezen is één keer een download van ongeveer 10 MB nodig (Nederlands en Engels). Daarna werkt het zonder internet.
      </p>
      <p className="text-[14px]">
        Status:{' '}
        <strong className="font-medium">{ready === null ? 'Controleren…' : ready ? 'Offline beschikbaar' : 'Nog niet gedownload'}</strong>
      </p>
      {progress !== null && <ProgressBar value={progress} label="Voortgang van de download" />}
      <div className="flex flex-wrap gap-2">
        {!ready && (
          <Button
            variant="primary"
            icon={<Download className="size-5" />}
            disabled={!online || progress !== null}
            loading={progress !== null}
            onClick={() => {
              setProgress(0);
              downloadOcrAssets(['nld', 'eng'], (done, total) => setProgress(done / total))
                .then(() => toast('Tekstherkenning werkt nu ook offline.'))
                .catch((err: unknown) => toast(toUserMessage(err), 'error'))
                .finally(() => {
                  setProgress(null);
                  refresh();
                });
            }}
          >
            {online ? 'Downloaden voor offline gebruik' : 'Maak verbinding om te downloaden'}
          </Button>
        )}
        {ready && (
          <Button
            variant="ghost"
            icon={<Trash2 className="size-5" />}
            onClick={() => void removeOcrAssets().then(refresh)}
          >
            Offline bestanden verwijderen
          </Button>
        )}
      </div>
    </Section>
  );
}

function CategoriesSection() {
  const categories = useLiveQuery(() => db.categories.orderBy('name').toArray(), []);
  const [renaming, setRenaming] = useState<{ from: string; to: string } | null>(null);
  const { toast, confirm } = useFeedback();
  if (!categories) return null;
  return (
    <Section id="categories" title="Categorieën" icon={<Pencil className="size-5" />}>
      {categories.length === 0 ? (
        <p className="text-[14px] text-ink-2">Nog geen categorieën. Voeg ze toe bij het bewerken van een recept.</p>
      ) : (
        <ul className="-my-1 divide-y divide-line/70">
          {categories.map((c) => (
            <li key={c.name} className="flex items-center gap-2 py-1.5">
              <span className="flex-1 text-[15px]">{c.name}</span>
              <IconButton label={`${c.name} hernoemen`} size="sm" onClick={() => setRenaming({ from: c.name, to: c.name })}>
                <Pencil className="size-4" />
              </IconButton>
              <IconButton
                label={`${c.name} verwijderen`}
                size="sm"
                onClick={async () => {
                  const ok = await confirm({
                    title: 'Categorie verwijderen?',
                    message: `“${c.name}” wordt bij alle recepten weggehaald. De recepten zelf blijven bewaard.`,
                    confirmLabel: 'Verwijderen',
                    danger: true,
                  });
                  if (ok) await deleteCategory(c.name).catch((err: unknown) => toast(toUserMessage(err), 'error'));
                }}
              >
                <Trash2 className="size-4" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={renaming !== null}
        onClose={() => setRenaming(null)}
        title="Categorie hernoemen"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRenaming(null)}>
              Annuleren
            </Button>
            <Button
              variant="primary"
              disabled={!renaming?.to.trim()}
              onClick={() => {
                if (!renaming) return;
                renameCategory(renaming.from, renaming.to)
                  .then(() => setRenaming(null))
                  .catch((err: unknown) => toast(toUserMessage(err), 'error'));
              }}
            >
              Hernoemen
            </Button>
          </>
        }
      >
        <input
          className="field"
          aria-label="Naam van de categorie"
          value={renaming?.to ?? ''}
          onChange={(e) => setRenaming((r) => (r ? { ...r, to: e.target.value } : r))}
        />
      </Dialog>
    </Section>
  );
}

function InstallSection() {
  const { canPrompt, prompt, installed } = useInstallPrompt();
  const platform = detectPlatform();
  return (
    <Section id="install" title="App installeren" icon={<Smartphone className="size-5" />}>
      {installed ? (
        <p className="text-[14px] text-ink-2">Je gebruikt de geïnstalleerde app.</p>
      ) : (
        <>
          {canPrompt && (
            <Button variant="primary" icon={<Download className="size-5" />} onClick={() => void prompt()}>
              Receptenboek installeren
            </Button>
          )}
          {platform === 'ios' && (
            <ol className="list-decimal space-y-1 pl-5 text-[14px] text-ink-2">
              <li>Open deze pagina in Safari.</li>
              <li>
                Tik op de knop <strong className="text-ink">Deel</strong>.
              </li>
              <li>
                Kies <strong className="text-ink">Zet op beginscherm</strong> en daarna <strong className="text-ink">Voeg toe</strong>.
              </li>
            </ol>
          )}
          {platform === 'android' && !canPrompt && (
            <ol className="list-decimal space-y-1 pl-5 text-[14px] text-ink-2">
              <li>Open deze pagina in Chrome.</li>
              <li>
                Tik op het menu <strong className="text-ink">⋮</strong>.
              </li>
              <li>
                Kies <strong className="text-ink">App installeren</strong> of <strong className="text-ink">Toevoegen aan startscherm</strong>.
              </li>
            </ol>
          )}
          {platform === 'desktop' && !canPrompt && (
            <p className="text-[14px] text-ink-2">Gebruik in Chrome of Edge het installatie-icoon in de adresbalk. Kies in Safari op de Mac Archief → Voeg toe aan Dock.</p>
          )}
          <p className="text-[13px] text-ink-3">Een geïnstalleerde app vult het hele scherm, werkt offline en verkleint de kans dat de browser je gegevens wist.</p>
        </>
      )}
    </Section>
  );
}

function ResetSection() {
  const { confirm, toast } = useFeedback();
  return (
    <Section id="reset" title="Alles wissen" icon={<TriangleAlert className="size-5" />}>
      <p className="text-[14px] text-ink-2">Verwijdert alles op dit apparaat en ontkoppelt de cloudback-up. De cloudkopie blijft bestaan. Bewaar eerst je herstelcode en een ZIP.</p>
      <Button
        variant="danger"
        icon={<Trash2 className="size-5" />}
        onClick={async () => {
          const ok = await confirm({
            title: 'Alle gegevens verwijderen?',
            message: 'Alles wat deze app op dit apparaat bewaart, wordt verwijderd. Dit kun je niet ongedaan maken.',
            confirmLabel: 'Alles verwijderen',
            danger: true,
            requireText: 'WISSEN',
          });
          if (!ok) return;
          try {
            await resetAllData();
            await removeOcrAssets().catch(() => undefined);
            try {
              localStorage.clear();
              sessionStorage.clear();
            } catch {
              // ignore
            }
            toast('Alle gegevens zijn verwijderd.');
            window.location.hash = '#/';
            window.location.reload();
          } catch (err) {
            toast(toUserMessage(err), 'error');
          }
        }}
      >
        Alle gegevens wissen
      </Button>
    </Section>
  );
}

export function SettingsPage() {
  const [theme, setTheme] = useTheme();
  const [aiCode, setAiCode] = useSetting('aiImportCode', '');
  const { toast } = useFeedback();
  const route = useRoute();
  const section = route.query.get('section');
  useEffect(() => {
    if (section) document.getElementById(section)?.scrollIntoView({ block: 'start' });
  }, [section]);

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Instellingen" />
      <div className="grid items-start gap-6 lg:grid-cols-[11rem_minmax(0,1fr)] xl:gap-9">
        <nav className="sticky top-6 hidden lg:block" aria-label="Onderdelen van instellingen">
          <ul className="space-y-1">
            {Object.entries(SETTINGS_GROUPS).map(([id, title]) => (
              <li key={id}>
                <Link
                  to={'/settings?section=' + id}
                  className={section === id
                    ? 'block rounded-xl bg-accent-soft px-3 py-2.5 text-[13px] font-extrabold text-accent'
                    : 'block rounded-xl px-3 py-2.5 text-[13px] font-bold text-ink-2 hover:bg-surface-2'}
                >
                  {title}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="min-w-0 space-y-7 sm:space-y-9">
          <SettingsGroup id="preferences">
            <Section title="Weergave" icon={<Sun className="size-5" />}>
              <Segmented<ThemePreference>
                label="Thema"
                value={theme}
                onChange={setTheme}
                className="w-full max-w-83 [&>button]:flex-1"
                options={[
                  { value: 'system', label: 'Systeem', icon: <Monitor className="size-4" aria-hidden /> },
                  { value: 'light', label: 'Licht', icon: <Sun className="size-4" aria-hidden /> },
                  { value: 'dark', label: 'Donker', icon: <Moon className="size-4" aria-hidden /> },
                ]}
              />
            </Section>
          </SettingsGroup>

          <SettingsGroup id="data">
            <Section id="cloud" title="Cloudback-up" icon={<CloudUpload className="size-5" />}>
              <CloudSettings />
            </Section>
            <BackupSection />
            <StorageSection />
          </SettingsGroup>

          <SettingsGroup id="recipes">
            <OcrSection />
            <Section title="Importeren met AI" icon={<ShieldCheck className="size-5" />}>
              <p className="text-[14px] text-ink-2">
                Lezen met AI stuurt de gekozen tekst of foto’s naar Cloudflare. Je persoonlijke importcode komt niet in back-ups.
              </p>
              {aiCode && (
                <Button onClick={() => void setAiCode('').then(() => toast('Importcode verwijderd.')).catch(() => toast('De code kon niet worden verwijderd.', 'error'))}>
                  Importcode vergeten
                </Button>
              )}
            </Section>
            <CategoriesSection />
          </SettingsGroup>

          <SettingsGroup id="app">
            <InstallSection />
            <Section title="Over deze app" icon={<Info className="size-5" />}>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[14px]">
                <dt className="text-ink-3">Versie</dt>
                <dd>{__APP_VERSION__}</dd>
                <dt className="text-ink-3">Gegevens</dt>
                <dd>Je recepten staan op dit apparaat. Cloudback-up en importeren met AI zijn optioneel.</dd>
              </dl>
            </Section>
            <ResetSection />
          </SettingsGroup>
        </div>
      </div>
    </div>
  );
}
