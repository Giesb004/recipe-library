import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { BookOpen, CloudDownload, Heart, LayoutGrid, List, Plus, Search, SlidersHorizontal, X } from 'lucide-react';
import { db } from '../db/db';
import { setSetting } from '../db/repo';
import { useSetting } from '../hooks/useSetting';
import { allIngredients, recipeTotalTime } from '../lib/recipeModel';
import { navigate } from '../lib/router';
import type { Recipe } from '../types';
import { RecipeCard, RecipeRow } from '../components/RecipeVisuals';
import { Dialog } from '../components/Dialog';
import { Button, Chip, EmptyState, IconButton, LoadingState, Notice, PageHeader } from '../components/ui';

type SortKey = 'added' | 'edited' | 'alpha' | 'time';
const SORTS: { value: SortKey; label: string }[] = [
  { value: 'added', label: 'Laatst toegevoegd' },
  { value: 'edited', label: 'Laatst bewerkt' },
  { value: 'alpha', label: 'A–Z' },
  { value: 'time', label: 'Snelste eerst' },
];

function fold(s: string): string {
  return s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
}

function matches(recipe: Recipe, terms: string[]): boolean {
  if (!terms.length) return true;
  const haystack = fold(
    [
      recipe.title,
      ...recipe.categories,
      ...recipe.tags,
      ...allIngredients(recipe).flatMap((i) => [i.name, i.originalText]),
    ].join(' \n '),
  );
  return terms.every((t) => haystack.includes(t));
}

function sortRecipes(list: Recipe[], sort: SortKey): Recipe[] {
  const copy = [...list];
  switch (sort) {
    case 'added':
      return copy.sort((a, b) => b.createdAt - a.createdAt);
    case 'edited':
      return copy.sort((a, b) => b.updatedAt - a.updatedAt);
    case 'alpha':
      return copy.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
    case 'time':
      return copy.sort((a, b) => (recipeTotalTime(a) ?? Infinity) - (recipeTotalTime(b) ?? Infinity) || a.title.localeCompare(b.title));
  }
}

const MONTH = 30 * 24 * 60 * 60 * 1000;

function BackupReminder({ recipes }: { recipes: Recipe[] }) {
  const [reminder] = useSetting<'monthly' | 'off'>('backupReminder', 'monthly');
  const [lastBackupAt] = useSetting<number | null>('lastBackupAt', null);
  const [snoozedUntil] = useSetting<number>('backupReminderSnoozedUntil', 0);
  const [now] = useState(() => Date.now());
  if (reminder === 'off' || recipes.length === 0) return null;
  const oldest = Math.min(...recipes.map((r) => r.createdAt));
  const since = lastBackupAt ?? oldest;
  if (now - since < MONTH || now < snoozedUntil) return null;
  return (
    <div className="mb-4">
      <Notice
        tone="warn"
        icon={<CloudDownload className="size-5" aria-hidden />}
        action={
          <div className="flex gap-1">
            <Button size="sm" variant="ghost" onClick={() => void setSetting('backupReminderSnoozedUntil', now + 7 * 24 * 60 * 60 * 1000)}>
              Later
            </Button>
            <Button size="sm" variant="primary" onClick={() => navigate('/settings?section=backup')}>
              Back-up maken
            </Button>
          </div>
        }
      >
        {lastBackupAt ? 'Je laatste back-up is meer dan een maand oud.' : 'Je hebt nog geen back-up gemaakt.'}
      </Notice>
    </div>
  );
}

export function RecipesPage() {
  const recipes = useLiveQuery(() => db.recipes.toArray(), []);
  const categories = useLiveQuery(() => db.categories.toArray(), []);
  const [view, setView] = useSetting<'grid' | 'list'>('libraryView', 'grid');
  const [sort, setSort] = useSetting<SortKey>('librarySort', 'added');
  const [query, setQuery] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [category, setCategory] = useState<string | null>(null);
  const [tag, setTag] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const allCategories = useMemo(() => {
    const names = new Set<string>((categories ?? []).map((c) => c.name));
    (recipes ?? []).forEach((r) => r.categories.forEach((c) => names.add(c)));
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [categories, recipes]);
  const allTags = useMemo(() => {
    const names = new Set<string>();
    (recipes ?? []).forEach((r) => r.tags.forEach((t) => names.add(t)));
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [recipes]);

  const visible = useMemo(() => {
    const terms = fold(query).split(/\s+/).filter(Boolean);
    const filtered = (recipes ?? []).filter(
      (r) =>
        (!favoritesOnly || r.favorite) &&
        (!category || r.categories.includes(category)) &&
        (!tag || r.tags.includes(tag)) &&
        matches(r, terms),
    );
    return sortRecipes(filtered, sort);
  }, [recipes, query, favoritesOnly, category, tag, sort]);

  if (recipes === undefined) return <LoadingState />;
  const hasFilters = Boolean(query || favoritesOnly || category || tag);
  const reset = () => {
    setQuery('');
    setFavoritesOnly(false);
    setCategory(null);
    setTag(null);
  };

  return (
    <div>
      <PageHeader
        title="Recepten"
        subtitle={recipes.length ? recipes.length + (recipes.length === 1 ? ' recept in je receptenboek' : ' recepten in je receptenboek') : undefined}
      />

      <BackupReminder recipes={recipes} />

      {recipes.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="size-7" />}
          title="Je receptenboek is nog leeg"
          action={
            <Button variant="primary" icon={<Plus className="size-5" />} onClick={() => navigate('/import')}>
              Voeg je eerste recept toe
            </Button>
          }
        >
          Plak een recept, maak er een foto van of schrijf het zelf.
        </EmptyState>
      ) : (
        <>
          <div className="flex items-center gap-2.5">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-[19px] -translate-y-1/2 text-ink-3" aria-hidden />
              <input
                type="search"
                className="field h-12 border-transparent bg-surface shadow-soft pr-10 pl-11 [&::-webkit-search-cancel-button]:appearance-none"
                placeholder="Zoek recepten…"
                aria-label="Zoek recepten"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              {query && (
                <IconButton label="Zoekopdracht wissen" size="sm" onClick={() => setQuery('')} className="absolute top-1/2 right-1 -translate-y-1/2">
                  <X className="size-4" aria-hidden />
                </IconButton>
              )}
            </div>
            <Button
              className="h-12 px-3 sm:px-4"
              variant={tag || sort !== 'added' ? 'soft' : 'secondary'}
              icon={<SlidersHorizontal className="size-[18px]" aria-hidden />}
              aria-haspopup="dialog"
              onClick={() => setFiltersOpen(true)}
            >
              Filters{(tag || sort !== 'added') && <span aria-label="Sortering of labelfilter actief" className="size-1.5 rounded-full bg-accent" />}
            </Button>
          </div>

          <div className="mt-3.5 flex flex-wrap items-center gap-2.5 sm:flex-nowrap sm:gap-4">
            <div role="group" className="category-scroll -mx-0.5 flex min-w-0 flex-1 items-center gap-2 overflow-x-auto px-0.5 py-1.5" aria-label="Categorieën">
              <Chip active={!category && !favoritesOnly && !tag} onClick={() => { setCategory(null); setFavoritesOnly(false); setTag(null); }}>Alles</Chip>
              <Chip active={favoritesOnly} onClick={() => setFavoritesOnly((value) => !value)}>
                <Heart className={favoritesOnly ? 'size-3.5 fill-current' : 'size-3.5'} aria-hidden /> Favorieten
              </Chip>
              {allCategories.map((name) => (
                <Chip key={name} active={category === name} onClick={() => setCategory(category === name ? null : name)}>{name}</Chip>
              ))}
            </div>
            <div role="group" className="flex shrink-0 rounded-xl bg-surface-2 p-0.5" aria-label="Weergave">
              <IconButton label="Rasterweergave" size="sm" variant={view === 'grid' ? 'secondary' : 'ghost'} className="size-9 rounded-lg" aria-pressed={view === 'grid'} onClick={() => void setView('grid')}>
                <LayoutGrid className="size-[17px]" aria-hidden />
              </IconButton>
              <IconButton label="Lijstweergave" size="sm" variant={view === 'list' ? 'secondary' : 'ghost'} className="size-9 rounded-lg" aria-pressed={view === 'list'} onClick={() => void setView('list')}>
                <List className="size-[17px]" aria-hidden />
              </IconButton>
            </div>
          </div>
          {hasFilters && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px] font-semibold text-ink-3" aria-live="polite">
              <span>{visible.length} {visible.length === 1 ? 'resultaat' : 'resultaten'}</span>
              {category && <Chip active onClick={() => setCategory(null)}>{category}<X className="size-3.5" aria-hidden /></Chip>}
              {tag && <Chip active onClick={() => setTag(null)}>#{tag}<X className="size-3.5" aria-hidden /></Chip>}
            </div>
          )}

          {visible.length === 0 ? (
            <div className="mt-5">
              <EmptyState icon={<Search className="size-7" />} title="Geen recepten gevonden" action={hasFilters ? <Button onClick={reset}>Filters wissen</Button> : undefined}>
                Probeer een andere zoekterm of haal een filter weg.
              </EmptyState>
            </div>
          ) : view === 'grid' ? (
            <ul className="mt-5 grid grid-cols-2 gap-3 sm:gap-5 lg:mt-6 lg:grid-cols-3 2xl:grid-cols-4" aria-label="Recepten">
              {visible.map((recipe) => <li key={recipe.id} className="min-w-0"><RecipeCard recipe={recipe} /></li>)}
            </ul>
          ) : (
            <ul className="mt-3 divide-y divide-line" aria-label="Recepten">
              {visible.map((recipe) => <li key={recipe.id}><RecipeRow recipe={recipe} /></li>)}
            </ul>
          )}
        </>
      )}

      <Dialog
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Sorteren en filteren"
        footer={
          <>
            <Button variant="ghost" onClick={() => { reset(); void setSort('added'); }}>Herstellen</Button>
            <Button variant="primary" onClick={() => setFiltersOpen(false)}>Recepten tonen</Button>
          </>
        }
      >
        <label className="block">
          <span className="label">Sorteren op</span>
          <select className="field" value={sort} onChange={(event) => void setSort(event.target.value as SortKey)}>
            {SORTS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        {allTags.length > 0 && (
          <fieldset className="mt-5">
            <legend className="label">Labels</legend>
            <div className="flex flex-wrap gap-2">
              <Chip active={!tag} onClick={() => setTag(null)}>Alle labels</Chip>
              {allTags.map((name) => <Chip key={name} active={tag === name} onClick={() => setTag(tag === name ? null : name)}>#{name}</Chip>)}
            </div>
          </fieldset>
        )}
      </Dialog>
    </div>
  );
}
