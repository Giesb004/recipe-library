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
  progress('Checking cloud storage…');
  try {
    await action();
    report({});
  } catch (error) {
    report({
      error: toUserMessage(error, 'Could not complete the cloud backup. Check your connection and try again. Your local data is safe.'),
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
          toast('Cloud backup paused. Check Settings → Cloud backup.', 'error');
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
        }).catch(() => report({ error: 'Could not check the saved library. Please retry.' }));
      },
      error: () => report({ error: 'Could not check for changes. Reopen the app to retry.' }),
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
      toast('Cloud backup is on.');
      return;
    }
    if (!head) {
      if (current) throw new UserFacingError('No cloud copy found. Your local library is unchanged.');
      if (!localData) throw new UserFacingError('This browser has no saved data. Open the app where your recipes are saved or add your first recipe, then connect.');
      if (!await confirm({
        title: 'Start automatic backup?',
        message: `Back up this library (${localCount} saved recipes) to your private Cloudflare storage? This device will remember your recovery code. Keep a separate copy of the code in a password manager.`,
        confirmLabel: 'Start backup',
      })) return;
      await uploadLibrary(key, null, progress);
      toast('Cloud backup is on.');
    } else {
      const date = new Date(head.updatedAt).toLocaleString();
      if (!await confirm({
        title: 'Restore from cloud?',
        message: `Use the backup from ${date} (${formatBytes(head.bytes)}) and enable automatic backup? ` +
          (localData ? `This replaces the saved library on this device, including ${localCount} recipes, plans, shopping lists and cooking progress. Download a ZIP first to keep local changes.` : 'Your saved library will be downloaded to this device.'),
        confirmLabel: 'Restore from cloud',
        danger: localData,
        requireText: localData ? 'RESTORE' : undefined,
      })) return;
      progress('Restoring library…');
      await restoreCloud(key, head, before, current ?? null, progress);
      toast('Library restored. Automatic backup is on.');
    }
    setCode('');
  });

  const keepPhoneCopy = () => run(async () => {
    if (!current) return;
    const head = await (await cloudStorage(current.code)).head();
    if (!head) throw new UserFacingError('No cloud backup was found. Your local library is safe.');
    if (!await confirm({
      title: 'Save the existing cloud backup',
      message: `Download a ZIP of the cloud copy from ${new Date(head.updatedAt).toLocaleString()} before making this device’s library the active backup.`,
      confirmLabel: 'Download cloud ZIP',
    })) throw new CloudConflictError();

    progress('Preparing cloud ZIP…');
    const file = await exportCloudBackup(current.code, head, progress);
    downloadBlob(file.blob, file.fileName);
    if (!await confirm({
      title: 'Back up this device’s library?',
      message: 'Once the ZIP is saved in Downloads, continue to make the recipes, plans and lists on this device the active Cloudflare backup.',
      confirmLabel: 'Back up this device',
      danger: true,
    })) throw new CloudConflictError();
    await uploadLibrary(current.code, current, progress, head.version);
    toast('Cloud backup is up to date.');
  });

  return (
    <div className="space-y-3">
      <p className="text-[14px] text-ink-2">
        Recipes, cover photos, the planner, shopping lists and cooking progress are encrypted on this device before upload to Cloudflare. Drafts and access codes stay here.
      </p>
      {current ? (
        <>
          <Notice tone={status.conflict ? 'warn' : 'success'} icon={<ShieldCheck className="size-5" />}>
            <strong>{status.conflict ? 'Automatic backup paused' : 'Automatic backup on'}</strong>
            <p>Last saved {new Date(current.updatedAt).toLocaleString()}</p>
            <p>{current.count} {current.count === 1 ? 'recipe' : 'recipes'} · {formatBytes(current.bytes)}</p>
          </Notice>
          <p className="text-[14px] text-ink-2">Changes upload while the app is open and online. Use your recovery code on a new phone to restore the latest copy.</p>
          <div className="flex flex-wrap gap-2">
            <Button icon={<RefreshCw className="size-4" />} variant="soft" disabled={!!busy} onClick={() => void save().then(() => {
              if (!status.error && !status.busy) toast('Cloud backup is up to date.');
            })}>Back up now</Button>
            {status.conflict && <Button disabled={!!busy} onClick={() => void keepPhoneCopy()}>Keep this device’s copy</Button>}
            <Button disabled={!!busy} onClick={() => void connect()}>Restore from cloud</Button>
            <Button variant="ghost" disabled={!!busy} onClick={() => void run(async () => {
              if (!await confirm({ title: 'Disconnect this device?', message: 'Automatic backup will stop. Both copies are kept. Keep your recovery code to reconnect.', confirmLabel: 'Disconnect' })) return;
              await disconnectCloud();
              setCode('');
            })}>Disconnect</Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-[14px] text-ink-2">Use the private recovery file to start automatic backup or restore a saved library. Keep it safe. Anyone with this code can access your cloud copy.</p>
          <input type="file" ref={file} className="sr-only" aria-label="Recovery file" tabIndex={-1} accept=".txt,text/plain" onChange={(event) => {
            const selected = event.target.files?.[0];
            event.target.value = '';
            if (!selected) return;
            void run(async () => {
              setCode('');
              if (selected.size > 256) throw new UserFacingError('Choose the small .txt recovery file.');
              setCode(checkCloudCode(await selected.text()));
            });
          }} />
          <Button icon={<FileKey className="size-5" />} onClick={() => file.current?.click()} disabled={!!busy}>Choose recovery file</Button>
          <label className="block">
            <span className="label">Or paste your recovery code</span>
            <input className="field" type="password" autoComplete="off" autoCapitalize="none" spellCheck={false} value={code}
              placeholder="43-character code" onChange={(event) => setCode(event.target.value)} />
          </label>
          <Button variant="primary" disabled={!code.trim() || !!busy || current === undefined} onClick={() => void connect()}>Connect to Cloudflare</Button>
        </>
      )}
      {busy && <Notice>{busy}</Notice>}
      {queued && <Notice>Changes waiting for backup. Keep the app open while online.</Notice>}
      {error && <Notice tone="warn">{error}</Notice>}
    </div>
  );
}
