import { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { db } from '../db/db';
import { addImportDraft, saveImage } from '../db/repo';
import { useOnline } from '../hooks/usePwa';
import { useSetting } from '../hooks/useSetting';
import { inputProblem, recognizeRecipe, type AiSource } from '../lib/aiImport';
import { toUserMessage } from '../lib/errors';
import { navigate } from '../lib/router';
import { Dialog } from './Dialog';
import { Button, Notice } from './ui';

export function AiImport({ source, cover }: { source: AiSource; cover?: File }) {
  const [saved, rememberCode] = useSetting('aiImportCode', '');
  const [code, setCode] = useState('');
  const [remember, setRemember] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null);
  const online = useOnline();
  const problem = inputProblem(source);
  const isText = typeof source === 'string';
  useEffect(() => () => controller.current?.abort(), []);

  function close() {
    controller.current?.abort();
    controller.current = null;
    setOpen(false);
    setCode('');
    setBusy(false);
  }

  async function run() {
    if (controller.current) return;
    const task = new AbortController();
    controller.current = task;
    setBusy(true);
    setError('');
    const timeout = window.setTimeout(() => task.abort(), 75000);
    try {
      if (await db.drafts.get('import')) {
        setError('Ga eerst verder met de openstaande import of verwijder die.');
        return;
      }
      const { recipe, warnings } = await recognizeRecipe(source, code.trim(), task.signal);
      task.signal.throwIfAborted();
      if (cover) recipe.imageId = await saveImage(cover);
      task.signal.throwIfAborted();
      if (remember || saved) await rememberCode(remember ? code.trim() : '');
      task.signal.throwIfAborted();
      await addImportDraft({ recipe, warnings, sourceText: isText ? source : null });
      if (!task.signal.aborted) navigate('/import/review');
    } catch (err) {
      if (controller.current === task) {
        setError(task.signal.aborted ? 'De AI deed er te lang over. Probeer het opnieuw of importeer zonder AI.' : toUserMessage(err, 'Het recept kon niet worden gelezen. Controleer je verbinding of importeer zonder AI.'));
      }
    } finally {
      clearTimeout(timeout);
      if (controller.current === task) {
        controller.current = null;
        setBusy(false);
      }
    }
  }

  return (
    <>
      <Button variant="soft" icon={<Sparkles className="size-4" />} disabled={!online} onClick={() => {
        setCode(saved);
        setRemember(Boolean(saved));
        setError('');
        setOpen(true);
      }}>
        {online ? 'Lezen met AI' : 'AI is offline'}
      </Button>
      <Dialog
        open={open}
        title="Lezen met AI"
        onClose={close}
        footer={
          <>
            <Button variant="ghost" onClick={close}>Annuleren</Button>
            <Button variant="primary" loading={busy} disabled={!online || !code.trim() || Boolean(problem)} onClick={() => void run()}>
              {busy ? 'Lezen…' : 'Versturen en controleren'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-[15px] text-ink-2">
            Naar Cloudflare Workers AI {isText ? 'gaat alleen de geplakte tekst' : source.length === 1 ? 'gaat één verkleinde foto' : 'gaan ' + source.length + ' verkleinde foto’s'}. Je receptenboek blijft op dit apparaat. Controleer het resultaat voordat je het opslaat.
          </p>
          <label className="block">
            <span className="label">Persoonlijke importcode</span>
            <input className="field" type="password" autoComplete="off" autoCapitalize="none" spellCheck={false} value={code} disabled={busy} onChange={(e) => { setCode(e.target.value); setError(''); }} />
            <span className="mt-1 block text-[13px] text-ink-3">Gebruik de code van dit receptenboek. Vul hier nooit je Cloudflare-wachtwoord of API-token in.</span>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-[var(--c-accent)]" checked={remember} disabled={busy} onChange={(e) => setRemember(e.target.checked)} />
            Code onthouden op dit apparaat
          </label>
          {(error || problem || !online) && <div role="alert"><Notice tone="warn">{error || problem || 'Maak verbinding met internet om AI te gebruiken.'}</Notice></div>}
        </div>
      </Dialog>
    </>
  );
}
