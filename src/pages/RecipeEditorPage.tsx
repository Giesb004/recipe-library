import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, Camera, ChevronDown, FileText, ImagePlus, Loader2, Plus, Search, Trash2, X } from 'lucide-react';
import { db } from '../db/db';
import { deleteDraft, findDuplicatesFor, getSetting, saveDraft, saveImage, saveRecipe, setSetting } from '../db/repo';
import { IngredientGroupsEditor } from '../components/editor/IngredientEditor';
import { StepsEditor } from '../components/editor/StepsEditor';
import { useFeedback } from '../components/feedback';
import { CoverAttribution } from '../components/CoverAttribution';
import { CoverSearchDialog } from '../components/CoverSearchDialog';
import { Button, Chip, EmptyState, IconButton, LoadingState, Notice, PageHeader, cx } from '../components/ui';
import { useImageUrl } from '../hooks/useImageUrl';
import { toUserMessage } from '../lib/errors';
import { ACCEPT_ATTRIBUTE, validateImageFile } from '../lib/image';
import { emptyRecipe } from '../lib/recipeParser';
import { goBack, Link, navigate, setNavigationGuard } from '../lib/router';
import { requestPersistentStorage } from '../lib/storage';
import type { CoverCredit, Recipe, RecipeLanguage } from '../types';

type Mode = 'new' | 'edit' | 'import';

function draftKeyFor(mode: Mode, recipeId?: string): string {
  if (mode === 'edit') return `edit:${recipeId}`;
  return mode;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card min-w-0 p-4 sm:p-5 xl:p-6">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="section-title">{title}</h2>
      </div>
      {children}
    </section>
  );
}

function MinutesField({ label, value, onChange }: { label: string; value: number | null; onChange: (v: number | null) => void }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <div className="relative">
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={10080}
          className="field h-11 pr-9 pl-2.5"
          value={value ?? ''}
          onChange={(e) => {
            const n = Number(e.target.value);
            onChange(e.target.value === '' || !Number.isFinite(n) || n <= 0 ? null : Math.round(n));
          }}
        />
        <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[11px] text-ink-3">min</span>
      </div>
    </label>
  );
}

function CoverImageField({ recipe, onChange }: {
  recipe: Recipe;
  onChange: (id: string | null, credit?: CoverCredit) => void;
}) {
  const { imageId, coverCredit, title } = recipe;
  const url = useImageUrl(imageId);
  const [busy, setBusy] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const { toast } = useFeedback();
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);

  const handle = async (file: File | undefined) => {
    if (!file) return;
    const problem = validateImageFile(file);
    if (problem) {
      toast(problem, 'error');
      return;
    }
    setBusy(true);
    try {
      onChange(await saveImage(file));
    } catch (err) {
      toast(toUserMessage(err, 'Deze afbeelding kon niet worden verwerkt. Probeer een andere.'), 'error');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
      if (cameraRef.current) cameraRef.current.value = '';
    }
  };

  return (
    <div>
      <input ref={fileRef} type="file" accept={ACCEPT_ATTRIBUTE} aria-label="Bestand voor receptfoto" className="sr-only" tabIndex={-1} onChange={(e) => void handle(e.target.files?.[0])} />
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" aria-label="Receptfoto maken met camera" className="sr-only" tabIndex={-1} onChange={(e) => void handle(e.target.files?.[0])} />
      {url && (
        <div className="mb-3 overflow-hidden rounded-2xl bg-surface-2">
          <div className="relative">
            <img src={url} alt="Receptfoto" className="max-h-64 w-full object-cover" />
            <div className="absolute right-2 bottom-2 flex gap-2">
              <Button size="sm" className="bg-surface/90 backdrop-blur" loading={busy} icon={<ImagePlus className="size-4" />} onClick={() => fileRef.current?.click()}>
                Vervangen
              </Button>
              <Button size="sm" className="bg-surface/90 backdrop-blur" icon={<Trash2 className="size-4" />} disabled={busy} onClick={() => onChange(null)}>
                Verwijderen
              </Button>
            </div>
          </div>
          {coverCredit && <CoverAttribution credit={coverCredit} />}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="soft" icon={<Search className="size-5" />} disabled={busy} onClick={() => setSearchOpen(true)}>
          Foto zoeken
        </Button>
        {!url && (
          <>
            <Button loading={busy} icon={<ImagePlus className="size-5" />} onClick={() => fileRef.current?.click()}>
              Foto kiezen
            </Button>
            <Button icon={<Camera className="size-5" />} disabled={busy} onClick={() => cameraRef.current?.click()}>
              Foto maken
            </Button>
          </>
        )}
      </div>
      {searchOpen && (
        <CoverSearchDialog title={title} language={recipe.language} onClose={() => setSearchOpen(false)} onSelect={(id, credit) => {
          onChange(id, credit);
          setSearchOpen(false);
        }} />
      )}
    </div>
  );
}

function TagsField({ tags, onChange }: { tags: string[]; onChange: (tags: string[]) => void }) {
  const [text, setText] = useState('');
  const add = () => {
    const parts = text
      .split(',')
      .map((t) => t.trim().replace(/^#/, ''))
      .filter(Boolean);
    if (parts.length) onChange(Array.from(new Set([...tags, ...parts])));
    setText('');
  };
  return (
    <div>
      {tags.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-1.5">
          {tags.map((t) => (
            <li key={t} className="inline-flex items-center gap-1 rounded-full bg-surface-2 py-1 pr-1 pl-3 text-[14px]">
              #{t}
              <button type="button" aria-label={`Label ${t} verwijderen`} className="rounded-full p-1 text-ink-3 hover:text-ink" onClick={() => onChange(tags.filter((x) => x !== t))}>
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <input
          className="field h-11"
          placeholder="Labels, bijv. vegetarisch, snel"
          aria-label="Nieuw label"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              add();
            }
          }}
          onBlur={() => text.trim() && add()}
        />
        <Button onClick={add} disabled={!text.trim()}>
          Toevoegen
        </Button>
      </div>
    </div>
  );
}

function CategoriesField({ selected, onChange }: { selected: string[]; onChange: (c: string[]) => void }) {
  const stored = useLiveQuery(() => db.categories.toArray(), []);
  const [adding, setAdding] = useState('');
  const names = Array.from(new Set([...(stored ?? []).map((c) => c.name), ...selected])).sort((a, b) => a.localeCompare(b));
  const toggle = (name: string) => onChange(selected.includes(name) ? selected.filter((c) => c !== name) : [...selected, name]);
  return (
    <div>
      {names.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-2">
          {names.map((n) => (
            <Chip key={n} active={selected.includes(n)} onClick={() => toggle(n)}>
              {n}
            </Chip>
          ))}
        </div>
      )}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const name = adding.trim();
          if (!name) return;
          if (!selected.includes(name)) onChange([...selected, name]);
          setAdding('');
        }}
      >
        <input className="field h-11" placeholder="Nieuwe categorie, bijv. Pasta" aria-label="Nieuwe categorie" value={adding} onChange={(e) => setAdding(e.target.value)} />
        <Button type="submit" icon={<Plus className="size-4" />} disabled={!adding.trim()}>
          Toevoegen
        </Button>
      </form>
    </div>
  );
}

interface LoadedState {
  recipe: Recipe;
  original: Recipe | null;
  warnings: string[];
  sourceText: string | null;
  restoredDraft: boolean;
}

export function RecipeEditorPage({ mode, recipeId }: { mode: Mode; recipeId?: string }) {
  const draftKey = draftKeyFor(mode, recipeId);
  const { toast, confirm } = useFeedback();
  const [state, setState] = useState<LoadedState | null | 'missing'>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showSource, setShowSource] = useState(false);
  const dirtyRef = useRef(false);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  // Load recipe and any saved draft.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const draft = await db.drafts.get(draftKey);
      if (mode === 'edit') {
        const original = (await db.recipes.get(recipeId as string)) ?? null;
        if (!original) return 'missing' as const;
        const useDraft = draft && draft.updatedAt > original.updatedAt;
        return {
          recipe: useDraft ? draft.recipe : structuredClone(original),
          original,
          warnings: [],
          sourceText: null,
          restoredDraft: Boolean(useDraft),
        };
      }
      if (mode === 'import') {
        if (!draft) return 'missing' as const;
        return { recipe: draft.recipe, original: null, warnings: draft.warnings, sourceText: draft.sourceText, restoredDraft: false };
      }
      if (draft) return { recipe: draft.recipe, original: null, warnings: [], sourceText: null, restoredDraft: true };
      return { recipe: emptyRecipe(), original: null, warnings: [], sourceText: null, restoredDraft: false };
    })()
      .then((result) => {
        if (cancelled) return;
        setState(result);
        // A restored draft or an import that hasn't been saved yet counts as unsaved work.
        if (result !== 'missing' && (result.restoredDraft || mode === 'import')) setDirty(true);
      })
      .catch((err: unknown) => {
        if (!cancelled) toast(toUserMessage(err), 'error');
      });
    return () => {
      cancelled = true;
    };
  }, [draftKey, mode, recipeId, toast]);

  // Autosave the draft shortly after each change.
  const recipe = state && state !== 'missing' ? state.recipe : null;
  useEffect(() => {
    if (!recipe || !dirty || state === null || state === 'missing') return;
    const t = window.setTimeout(() => {
      saveDraft({ key: draftKey, recipe, sourceText: state.sourceText, warnings: state.warnings }).catch(() => undefined);
    }, 500);
    return () => window.clearTimeout(t);
  }, [recipe, dirty, draftKey, state]);

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    setNavigationGuard(() => {
      if (!dirtyRef.current) return true;
      const ok = window.confirm('Je wijzigingen zijn niet opgeslagen. Toch weggaan?');
      if (ok) {
        dirtyRef.current = false;
        void deleteDraft(draftKey);
      }
      return ok;
    });
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      setNavigationGuard(null);
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, [draftKey]);

  const update = useCallback((patch: Partial<Recipe>) => {
    setState((s) => (s && s !== 'missing' ? { ...s, recipe: { ...s.recipe, ...patch } } : s));
    setDirty(true);
  }, []);

  if (state === null) return <LoadingState />;
  if (state === 'missing') {
    return (
      <EmptyState
        icon={<FileText className="size-7" />}
        title={mode === 'import' ? 'Niets om te controleren' : 'Recept niet gevonden'}
        action={<Button onClick={() => navigate(mode === 'import' ? '/import' : '/', { force: true })}>{mode === 'import' ? 'Recept toevoegen' : 'Terug naar recepten'}</Button>}
      >
        {mode === 'import' ? 'Plak een tekst of voeg foto’s toe om te beginnen.' : 'Misschien is het verwijderd.'}
      </EmptyState>
    );
  }

  const r = state.recipe;
  const leaveTo = mode === 'edit' ? `/recipe/${recipeId}` : mode === 'import' ? '/import' : '/';

  const cancel = async () => {
    if (dirty) {
      const ok = await confirm({
        title: 'Wijzigingen weggooien?',
        message: mode === 'import' ? 'Het geïmporteerde recept wordt niet opgeslagen.' : 'Je wijzigingen gaan verloren.',
        confirmLabel: 'Weggooien',
        danger: true,
      });
      if (!ok) return;
    }
    setDirty(false);
    dirtyRef.current = false;
    await deleteDraft(draftKey).catch(() => undefined);
    if (mode === 'import') navigate('/import', { force: true, replace: true });
    else goBack(leaveTo);
  };

  const save = async () => {
    if (!r.title.trim()) {
      toast('Geef het recept eerst een titel.', 'error');
      document.getElementById('recipe-title')?.focus();
      return;
    }
    setSaving(true);
    try {
      if (mode !== 'edit') {
        const dups = await findDuplicatesFor(r);
        if (dups.length) {
          const ok = await confirm({
            title: 'Dit recept lijkt op een ander',
            message: (
              <div className="space-y-2">
                <p>{dups.length === 1 ? 'Je hebt al een recept dat hierop lijkt' : 'Je hebt al recepten die hierop lijken'}:</p>
                <ul className="list-disc pl-5 text-ink">
                  {dups.slice(0, 3).map((d) => (
                    <li key={d.recipe.id}>
                      <Link to={`/recipe/${d.recipe.id}`} className="underline underline-offset-2">
                        {d.recipe.title || 'Naamloos recept'}
                      </Link>
                      <span className="text-ink-3"> ({d.reason === 'title' ? 'zelfde titel' : 'zelfde ingrediënten'})</span>
                    </li>
                  ))}
                </ul>
                <p>Er wordt niets overschreven. Wil je dit als apart recept opslaan?</p>
              </div>
            ),
            confirmLabel: 'Opslaan als nieuw recept',
          });
          if (!ok) return;
        }
      }
      const saved = await saveRecipe(r, draftKey);
      setDirty(false);
      dirtyRef.current = false;
      toast(mode === 'edit' ? 'Wijzigingen opgeslagen' : 'Recept opgeslagen');
      // Ask the browser to protect the library from automatic eviction once.
      if (!(await getSetting('persistRequested', false))) {
        await setSetting('persistRequested', true);
        void requestPersistentStorage();
      }
      navigate(`/recipe/${saved.id}`, { replace: true, force: true });
    } catch (err) {
      toast(toUserMessage(err, 'Het recept kon niet worden opgeslagen. Je wijzigingen zijn bewaard als concept; probeer het opnieuw.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const title = mode === 'edit' ? 'Recept bewerken' : mode === 'import' ? 'Recept controleren' : 'Nieuw recept';

  return (
    <div className="mx-auto max-w-6xl pb-24 md:pb-20">
      <PageHeader
        title={title}
        leading={
          <IconButton label="Annuleren" onClick={() => void cancel()}>
            <X className="size-5" />
          </IconButton>
        }
        actions={
          <span className="hidden md:block">
            <Button variant="primary" size="sm" loading={saving} onClick={() => void save()}>
              Opslaan
            </Button>
          </span>
        }
      />

      <div className="space-y-4">
        {state.restoredDraft && (
          <Notice
            tone="info"
            action={
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  void deleteDraft(draftKey);
                  setState({ ...state, recipe: state.original ? structuredClone(state.original) : emptyRecipe(), restoredDraft: false });
                  setDirty(false);
                }}
              >
                Weggooien
              </Button>
            }
          >
            Je niet-opgeslagen wijzigingen zijn teruggezet.
          </Notice>
        )}

        {mode === 'import' && state.warnings.length > 0 && (
          <Notice tone="warn" icon={<AlertTriangle className="size-5" aria-hidden />}>
            <p className="font-medium">Controleer dit voordat je opslaat:</p>
            <ul className="mt-1 list-disc pl-5">
              {state.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </Notice>
        )}

        {mode === 'import' && state.sourceText && (
          <div className="card">
            <button
              type="button"
              aria-expanded={showSource}
              className="flex w-full items-center justify-between px-4 py-3 text-left text-[15px] font-medium"
              onClick={() => setShowSource((v) => !v)}
            >
              Originele tekst
              <ChevronDown className={cx('size-5 text-ink-3 transition-transform', showSource && 'rotate-180')} aria-hidden />
            </button>
            {showSource && (
              <pre className="max-h-80 overflow-auto border-t border-line px-4 py-3 font-sans text-[14px] leading-relaxed whitespace-pre-wrap text-ink-2">{state.sourceText}</pre>
            )}
          </div>
        )}

        <div className="grid items-start gap-4 lg:grid-cols-2 lg:gap-6">
          <Section title="Algemeen">
            <div className="space-y-4">
              <label className="block">
                <span className="label">Titel</span>
                <input
                  id="recipe-title"
                  className="field h-12 text-[18px] font-extrabold tracking-tight"
                  value={r.title}
                  placeholder="Naam van het recept"
                  required
                  onChange={(e) => update({ title: e.target.value })}
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="label">Personen</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={99}
                    className="field h-11"
                    placeholder="Onbekend"
                    value={r.servings ?? ''}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      update({ servings: e.target.value === '' || !Number.isFinite(n) || n <= 0 ? null : Math.min(99, Math.round(n)) });
                    }}
                  />
                </label>
                <label className="block">
                  <span className="label">Taal</span>
                  <select
                    className="field h-11"
                    value={r.language ?? ''}
                    onChange={(e) => update({ language: (e.target.value || null) as RecipeLanguage | null })}
                  >
                    <option value="">Onbekend</option>
                    <option value="nl">Nederlands</option>
                    <option value="en">Engels</option>
                    <option value="other">Anders</option>
                  </select>
                </label>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <MinutesField label="Voorbereiden" value={r.prepTime} onChange={(prepTime) => update({ prepTime })} />
                <MinutesField label="Koken" value={r.cookTime} onChange={(cookTime) => update({ cookTime })} />
                <MinutesField label="Totaal" value={r.totalTime} onChange={(totalTime) => update({ totalTime })} />
              </div>
            </div>
          </Section>
          <Section title="Foto">
            <CoverImageField recipe={r} onChange={(imageId, coverCredit) => update({ imageId, coverCredit })} />
          </Section>
        </div>
        <div className="grid items-start gap-4 lg:grid-cols-2 lg:gap-6">
          <Section title="Ingrediënten">
            <IngredientGroupsEditor groups={r.ingredientGroups} language={r.language} onChange={(ingredientGroups) => update({ ingredientGroups })} />
          </Section>
          <Section title="Bereiding">
            <StepsEditor steps={r.steps} onChange={(steps) => update({ steps })} />
          </Section>
        </div>
        <Section title="Notities">
            <textarea
              className="field min-h-28 leading-relaxed"
              placeholder="Eigen notities, variaties, serveertips…"
              aria-label="Notities"
              value={r.notes}
              onChange={(e) => update({ notes: e.target.value })}
            />
          </Section>
        <div className="grid items-start gap-4 lg:grid-cols-2 lg:gap-6">
          <Section title="Categorieën">
            <CategoriesField selected={r.categories} onChange={(categories) => update({ categories })} />
          </Section>
          <Section title="Labels">
            <TagsField tags={r.tags} onChange={(tags) => update({ tags })} />
          </Section>
        </div>
      </div>

      <div className="app-gutter fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 pt-3 pb-[max(env(safe-area-inset-bottom),1rem)] backdrop-blur-md md:left-(--sidebar-width)">
        <div className="mx-auto flex max-w-6xl items-center gap-1.5 sm:gap-3">
          <span className="flex-1 text-[13px] text-ink-3" aria-live="polite">
            {saving ? (
              <span className="inline-flex items-center gap-1.5">
                <Loader2 className="size-3.5 animate-spin" aria-hidden /> Opslaan…
              </span>
            ) : dirty ? (
              'Concept bewaard'
            ) : (
              ''
            )}
          </span>
          <Button variant="ghost" onClick={() => void cancel()}>
            Annuleren
          </Button>
            <Button variant="primary" loading={saving} onClick={() => void save()} className="min-w-27">
            Recept opslaan
          </Button>
        </div>
      </div>
    </div>
  );
}
