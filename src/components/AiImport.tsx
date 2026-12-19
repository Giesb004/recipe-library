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
        setError('Continue or discard the pending import first.');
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
        setError(task.signal.aborted ? 'AI took too long. Try again or import offline.' : toUserMessage(err, 'Could not read the recipe. Check your connection or use offline import.'));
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
        {online ? 'Read with AI' : 'AI offline'}
      </Button>
      <Dialog
        open={open}
        title="Read with AI"
        onClose={close}
        footer={
          <>
            <Button variant="ghost" onClick={close}>Cancel</Button>
            <Button variant="primary" loading={busy} disabled={!online || !code.trim() || Boolean(problem)} onClick={() => void run()}>
              {busy ? 'Reading…' : 'Send and review'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-[15px] text-ink-2">
            {isText ? 'Only the pasted text' : source.length === 1 ? 'One resized photo' : source.length + ' resized photos'} will be sent to Cloudflare Workers AI. Your library stays on this device. Check the result before saving.
          </p>
          <label className="block">
            <span className="label">Private import code</span>
            <input className="field" type="password" autoComplete="off" autoCapitalize="none" spellCheck={false} value={code} disabled={busy} onChange={(e) => { setCode(e.target.value); setError(''); }} />
            <span className="mt-1 block text-[13px] text-ink-3">Use the code for this recipe library. Never enter your Cloudflare password or API token.</span>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-[var(--c-accent)]" checked={remember} disabled={busy} onChange={(e) => setRemember(e.target.checked)} />
            Remember code on this device
          </label>
          {(error || problem || !online) && <div role="alert"><Notice tone="warn">{error || problem || 'Connect to the internet to use AI.'}</Notice></div>}
        </div>
      </Dialog>
    </>
  );
}
