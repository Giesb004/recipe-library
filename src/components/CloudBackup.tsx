import { liveQuery } from 'dexie';
import { useLiveQuery } from 'dexie-react-hooks';
import { FileKey, RefreshCw, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { account, disconnectCloud, exportCloudBackup, fingerprint, finishFirstUpload, restoreCloud, snapshot, uploadLibrary } from '../db/cloud';
import { checkCloudCode, CloudConflictError, cloudStorage } from '../lib/cloudStorage';
import { downloadBlob } from '../lib/download';
import { toUserMessage, UserFacingError } from '../lib/errors';
import { formatBytes } from '../lib/storage';
import { useFeedback } from './feedback';
import { Button, Notice } from './ui';

type Status = { busy?: string; error?: string; queued?: boolean; conflict?: boolean };
let status: Status = {};
const changes = new EventTarget();
function subscribe(fn: () => void) {
  changes.addEventListener('change', fn);
  return () => changes.removeEventListener('change', fn);
}
function report(next: Status) {
  status = next;
  changes.dispatchEvent(new Event('change'));
}
const progress = (busy: string) => report({ busy });

async function run(action: () => Promise<void>) {
  if (status.busy) return;
  progress('Cloudopslag controleren…');
  try {
    await action();
    report({});
  } catch (error) {
    report({
      error: toUserMessage(error, 'De cloudback-up is niet gelukt. Controleer je verbinding en probeer het opnieuw. De gegevens op dit apparaat zijn veilig.'),
      conflict: error instanceof CloudConflictError,
    });
  }
}

async function save() {
  await run(async () => {
    const current = await account();
    if (current) await uploadLibrary(current.code, current, progress);
  });
}

// Observe saved data only while connected. The persisted fingerprint also
// detects edits made offline or before the tab was closed.
export function CloudBackup() {
  const { toast } = useFeedback();
  useEffect(() => {
    let timer: number | undefined;
    let pending = false;
    let retry = false;
    let revision = 0;
    const flush = () => {
      if (!pending || status.conflict) return;
      if (status.busy) {
        timer = window.setTimeout(flush, 1500);
        return;
      }
      if (!navigator.onLine) { report({ queued: true }); return; }
      void save().then(() => {
        if (status.error && !retry) {
          retry = true;
          toast('Cloudback-up is gepauzeerd. Kijk bij Instellingen → Cloudback-up.', 'error');
        }
      });
    };
    const watcher = liveQuery(async () => {
      const current = await account();
      return current ? { current, local: await snapshot() } : null;
    }).subscribe({
      next: (value) => {
        const observed = ++revision;
        window.clearTimeout(timer);
        pending = false;
        retry = false;
        if (!value) return;
        const { local, current } = value;
        void fingerprint(local).then((hash) => {
          if (revision !== observed) return;
          pending = hash !== current.fingerprint;
          if (!pending) {
            if (status.queued) report({});
            return;
          }
          if (!status.busy) report({ queued: true });
          timer = window.setTimeout(flush, 1500);
        }).catch(() => report({ error: 'Het receptenboek kon niet worden gecontroleerd. Probeer het opnieuw.' }));
      },
      error: () => report({ error: 'Wijzigingen konden niet worden gecontroleerd. Open de app opnieuw.' }),
    });
    const resume = () => { if (!document.hidden) flush(); };
    window.addEventListener('online', flush);
    document.addEventListener('visibilitychange', resume);
    const interval = window.setInterval(resume, 120000);
    return () => {
      revision++;
      watcher.unsubscribe();
      window.clearTimeout(timer);
      window.clearInterval(interval);
      window.removeEventListener('online', flush);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [toast]);
  return null;
}

export function CloudSettings() {
  const current = useLiveQuery(account, []);
  const [code, setCode] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const { confirm, toast } = useFeedback();
  const { busy, error, queued } = useSyncExternalStore(subscribe, () => status);

  const connect = () => run(async () => {
    const key = checkCloudCode(current?.code ?? code);
    const client = await cloudStorage(key);
    const head = await client.head();
    const before = await snapshot();
    const localCount = before.recipes.length;
    const localData = Object.values(before).some((rows) => rows.length);
    if (head && !current && await finishFirstUpload(key, head)) {
      setCode('');
      toast('Cloudback-up staat aan.');
      return;
    }
    if (!head) {
      if (current) throw new UserFacingError('Geen cloudkopie gevonden. Je receptenboek op dit apparaat is niet gewijzigd.');
      if (!localData) throw new UserFacingError('Deze browser heeft geen opgeslagen gegevens. Open de app waar je recepten staan of voeg je eerste recept toe, en maak dan verbinding.');
      if (!await confirm({
        title: 'Automatische back-up starten?',
        message: `Een back-up van dit receptenboek (opgeslagen recepten: ${localCount}) maken in je eigen Cloudflare-opslag? Dit apparaat onthoudt je herstelcode. Bewaar de code ook in een wachtwoordbeheerder.`,
        confirmLabel: 'Back-up starten',
      })) return;
      await uploadLibrary(key, null, progress);
      toast('Cloudback-up staat aan.');
    } else {
      const date = new Date(head.updatedAt).toLocaleString('nl-NL');
      if (!await confirm({
        title: 'Terugzetten uit de cloud?',
        message: `De back-up van ${date} (${formatBytes(head.bytes)}) gebruiken en automatische back-up aanzetten? ` +
          (localData ? `Dit vervangt alles op dit apparaat: recepten (${localCount}), weekplanning, boodschappen en kookvoortgang. Download eerst een ZIP als je lokale wijzigingen wilt bewaren.` : 'Je receptenboek wordt op dit apparaat gezet.'),
        confirmLabel: 'Terugzetten uit cloud',
        danger: localData,
        requireText: localData ? 'HERSTEL' : undefined,
      })) return;
      progress('Receptenboek terugzetten…');
      await restoreCloud(key, head, before, current ?? null, progress);
      toast('Receptenboek teruggezet. Automatische back-up staat aan.');
    }
    setCode('');
  });

  const keepPhoneCopy = () => run(async () => {
    if (!current) return;
    const head = await (await cloudStorage(current.code)).head();
    if (!head) throw new UserFacingError('Geen cloudback-up gevonden. Je receptenboek op dit apparaat is veilig.');
    if (!await confirm({
      title: 'Bewaar eerst de bestaande cloudback-up',
      message: `Download een ZIP van de cloudkopie van ${new Date(head.updatedAt).toLocaleString('nl-NL')} voordat het receptenboek op dit apparaat de actieve back-up wordt.`,
      confirmLabel: 'Cloud-ZIP downloaden',
    })) throw new CloudConflictError();

    progress('Cloud-ZIP voorbereiden…');
    const file = await exportCloudBackup(current.code, head, progress);
    downloadBlob(file.blob, file.fileName);
    if (!await confirm({
      title: 'Back-up maken van dit apparaat?',
      message: 'Staat de ZIP bij je downloads? Ga dan verder. De recepten, planning en lijsten op dit apparaat worden dan de actieve Cloudflare-back-up.',
      confirmLabel: 'Back-up van dit apparaat',
      danger: true,
    })) throw new CloudConflictError();
    await uploadLibrary(current.code, current, progress, head.version);
    toast('De cloudback-up is bijgewerkt.');
  });

  return (
    <div className="space-y-3">
      <p className="text-[14px] text-ink-2">
        Recepten, foto’s, weekplanning, boodschappen en kookvoortgang worden op dit apparaat versleuteld voordat ze naar Cloudflare gaan. Concepten en toegangscodes blijven hier.
      </p>
      {current ? (
        <>
          <Notice tone={status.conflict ? 'warn' : 'success'} icon={<ShieldCheck className="size-5" />}>
            <strong>{status.conflict ? 'Automatische back-up gepauzeerd' : 'Automatische back-up staat aan'}</strong>
            <p>Laatst opgeslagen: {new Date(current.updatedAt).toLocaleString('nl-NL')}</p>
            <p>{current.count} {current.count === 1 ? 'recept' : 'recepten'} · {formatBytes(current.bytes)}</p>
          </Notice>
          <p className="text-[14px] text-ink-2">Wijzigingen worden verstuurd als de app open en online is. Met je herstelcode zet je de laatste kopie op een nieuwe telefoon.</p>
          <div className="flex flex-wrap gap-2">
            <Button icon={<RefreshCw className="size-4" />} variant="soft" disabled={!!busy} onClick={() => void save().then(() => {
              if (!status.error && !status.busy) toast('De cloudback-up is bijgewerkt.');
            })}>Nu back-up maken</Button>
            {status.conflict && <Button disabled={!!busy} onClick={() => void keepPhoneCopy()}>Kopie op dit apparaat houden</Button>}
            <Button disabled={!!busy} onClick={() => void connect()}>Terugzetten uit cloud</Button>
            <Button variant="ghost" disabled={!!busy} onClick={() => void run(async () => {
              if (!await confirm({ title: 'Dit apparaat ontkoppelen?', message: 'De automatische back-up stopt. Beide kopieën blijven bewaard. Bewaar je herstelcode om opnieuw te verbinden.', confirmLabel: 'Ontkoppelen' })) return;
              await disconnectCloud();
              setCode('');
            })}>Ontkoppelen</Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-[14px] text-ink-2">Met je herstelbestand start je de automatische back-up of zet je een bewaard receptenboek terug. Bewaar het goed: iedereen met deze code kan bij je cloudkopie.</p>
          <input type="file" ref={file} className="sr-only" aria-label="Herstelbestand" tabIndex={-1} accept=".txt,text/plain" onChange={(event) => {
            const selected = event.target.files?.[0];
            event.target.value = '';
            if (!selected) return;
            void run(async () => {
              setCode('');
              if (selected.size > 256) throw new UserFacingError('Kies het kleine .txt-herstelbestand.');
              setCode(checkCloudCode(await selected.text()));
            });
          }} />
          <Button icon={<FileKey className="size-5" />} onClick={() => file.current?.click()} disabled={!!busy}>Herstelbestand kiezen</Button>
          <label className="block">
            <span className="label">Of plak je herstelcode</span>
            <input className="field" type="password" autoComplete="off" autoCapitalize="none" spellCheck={false} value={code}
              placeholder="Code van 43 tekens" onChange={(event) => setCode(event.target.value)} />
          </label>
          <Button variant="primary" disabled={!code.trim() || !!busy || current === undefined} onClick={() => void connect()}>Verbinden met Cloudflare</Button>
        </>
      )}
      {busy && <Notice>{busy}</Notice>}
      {queued && <Notice>Er wachten wijzigingen op een back-up. Houd de app open terwijl je online bent.</Notice>}
      {error && <Notice tone="warn">{error}</Notice>}
    </div>
  );
}
