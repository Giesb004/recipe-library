import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { ArrowLeftRight, ChevronLeft, ChevronRight, Heart, Plus, Search, ShoppingBasket, Trash2 } from 'lucide-react';
import { db } from '../db/db';
import { addRecipesToShoppingList, addToPlan, removePlanEntry, updatePlanEntry, type ShoppingSource } from '../db/repo';
import { Dialog } from '../components/Dialog';
import { useFeedback } from '../components/feedback';
import { RecipeThumb } from '../components/RecipeVisuals';
import { Button, CheckIndicator, IconButton, LoadingState, Notice, PageHeader, cx } from '../components/ui';
import { addDays, formatDay, formatWeekRange, fromDateKey, isDateKey, isoWeek, startOfWeek, toDateKey, weekDays } from '../lib/dates';
import { toUserMessage } from '../lib/errors';
import { Link, navigate, useRoute } from '../lib/router';
import type { MealPlanEntry, Recipe } from '../types';

function RecipePicker({ open, onClose, onPick, title }: { open: boolean; onClose: () => void; onPick: (r: Recipe) => void; title: string }) {
  const recipes = useLiveQuery(() => db.recipes.orderBy('title').toArray(), []);
  const [query, setQuery] = useState('');
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (recipes ?? []).filter((r) => !q || r.title.toLowerCase().includes(q) || r.tags.some((t) => t.toLowerCase().includes(q)));
  }, [recipes, query]);
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      {recipes && recipes.length === 0 ? (
        <div className="py-6 text-center text-ink-2">
          <p>Je hebt nog geen recepten.</p>
          <Button className="mt-4" variant="primary" onClick={() => navigate('/import')}>
            Recept toevoegen
          </Button>
        </div>
      ) : (
        <>
          <div className="relative mb-3">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-ink-3" aria-hidden />
            <input type="search" className="field h-11 pl-11" placeholder="Zoek een recept" aria-label="Zoek een recept" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <ul className="-mx-2 max-h-[55dvh] overflow-y-auto">
            {list.map((r) => (
              <li key={r.id}>
                <button type="button" className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-surface-2" onClick={() => onPick(r)}>
                  <RecipeThumb recipe={r} className="size-11 shrink-0 rounded-lg text-[14px]" />
                  <span className="min-w-0 flex-1 truncate text-[16px]">{r.title}</span>
                  {r.favorite && <Heart className="size-4 fill-danger text-danger" aria-label="Favoriet" />}
                </button>
              </li>
            ))}
            {list.length === 0 && <li className="py-6 text-center text-ink-3">Geen recepten gevonden</li>}
          </ul>
        </>
      )}
    </Dialog>
  );
}

function Stepper({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="inline-flex items-center rounded-lg bg-surface-2 font-bold">
      <button type="button" aria-label="Minder personen" className="grid size-9 place-items-center rounded-lg text-ink-2 hover:bg-accent-soft disabled:opacity-40" disabled={value <= 1} onClick={() => onChange(value - 1)}>
        −
      </button>
      <span className="min-w-6 text-center text-[13px] tabular-nums" aria-label={`${value} ${value === 1 ? 'persoon' : 'personen'}`}>
        {value}
      </span>
      <button type="button" aria-label="Meer personen" className="grid size-9 place-items-center rounded-lg text-ink-2 hover:bg-accent-soft disabled:opacity-40" disabled={value >= 99} onClick={() => onChange(value + 1)}>
        +
      </button>
    </div>
  );
}

function PlanEntryRow({ entry, recipe, onReplace }: { entry: MealPlanEntry; recipe: Recipe | undefined; onReplace: () => void }) {
  const { toast } = useFeedback();
  const fail = (err: unknown) => toast(toUserMessage(err), 'error');
  if (!recipe) return null;
  return (
    <li className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-start gap-3 py-3 xl:grid-cols-1 xl:gap-2">
      <Link to={`/recipe/${recipe.id}`} tabIndex={-1} aria-hidden className="shrink-0">
        <RecipeThumb recipe={recipe} className="size-14 rounded-lg text-[16px] xl:aspect-4/3 xl:h-auto xl:w-full" />
      </Link>
      <div className="min-w-0 flex-1">
        <Link to={`/recipe/${recipe.id}`} className="line-clamp-2 text-[15px] leading-snug font-extrabold [overflow-wrap:anywhere] hover:text-accent xl:text-[13px]">
          {recipe.title}
        </Link>
        {!recipe.servings && <p className="text-[12px] text-ink-3">Aantal personen onbekend: niet omgerekend</p>}
        <div className="mt-2 flex flex-wrap items-center gap-1.5 xl:gap-0.5">
          <Stepper value={entry.servings} onChange={(servings) => void updatePlanEntry(entry.id, { servings }).catch(fail)} />
          <div className="ml-auto flex xl:ml-0">
            <IconButton label={`${recipe.title} vervangen`} size="sm" className="size-9" onClick={onReplace}>
              <ArrowLeftRight className="size-4" />
            </IconButton>
            <IconButton label={`${recipe.title} verwijderen`} size="sm" className="size-9" onClick={() => void removePlanEntry(entry.id).catch(fail)}>
              <Trash2 className="size-4" />
            </IconButton>
          </div>
        </div>
      </div>
    </li>
  );
}

export function PlannerPage() {
  const route = useRoute();
  const weekParam = route.query.get('week');
  const weekStart = startOfWeek(isDateKey(weekParam) ? fromDateKey(weekParam) : new Date());
  const days = weekDays(weekStart);
  const startKey = toDateKey(days[0]);
  const endKey = toDateKey(days[6]);
  const todayKey = toDateKey(new Date());

  const entries = useLiveQuery(() => db.mealPlan.where('date').between(startKey, endKey, true, true).toArray(), [startKey, endKey]);
  const recipeIds = useMemo(() => Array.from(new Set((entries ?? []).map((e) => e.recipeId))), [entries]);
  const recipes = useLiveQuery(() => db.recipes.bulkGet(recipeIds), [recipeIds]);
  const recipeMap = useMemo(() => new Map((recipes ?? []).filter((r): r is Recipe => Boolean(r)).map((r) => [r.id, r])), [recipes]);

  const [picker, setPicker] = useState<{ date: string; replace?: MealPlanEntry } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const { toast } = useFeedback();

  const goWeek = (offset: number) => navigate(`/planner?week=${toDateKey(addDays(weekStart, offset * 7))}`, { replace: true });

  const pick = (recipe: Recipe) => {
    if (!picker) return;
    const task = picker.replace
      ? updatePlanEntry(picker.replace.id, { recipeId: recipe.id })
      : addToPlan(picker.date, recipe.id, recipe.servings ?? 2);
    task.then(() => setPicker(null)).catch((err: unknown) => toast(toUserMessage(err), 'error'));
  };

  const generate = () => {
    const dates = selected.size ? selected : new Set(days.map(toDateKey));
    const sources: ShoppingSource[] = (entries ?? [])
      .filter((e) => dates.has(e.date) && recipeMap.has(e.recipeId))
      .sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order)
      .map((e) => {
        const recipe = recipeMap.get(e.recipeId) as Recipe;
        return {
          recipe,
          servings: e.servings,
          subtitle: `${formatDay(fromDateKey(e.date))} · ${e.servings} ${e.servings === 1 ? 'persoon' : 'personen'}`,
          sourceKey: `plan:${e.id}`,
        };
      });
    if (!sources.length) {
      toast(selected.size ? 'Er is niets gepland op de gekozen dagen.' : 'Er is deze week niets gepland.', 'info');
      return;
    }
    addRecipesToShoppingList(sources)
      .then(({ added, updated }) => {
        setSelected(new Set());
        toast(
          `${added + updated} ${added + updated === 1 ? 'recept' : 'recepten'} op je boodschappenlijst${updated ? ` (${updated} bijgewerkt)` : ''}`,
          'success',
          { label: 'Bekijken', onClick: () => navigate('/shopping') },
        );
      })
      .catch((err: unknown) => toast(toUserMessage(err), 'error'));
  };

  const plannedCount = (entries ?? []).length;
  const isCurrentWeek = toDateKey(startOfWeek(new Date())) === startKey;

  return (
    <div>
      <PageHeader title="Weekplanner" subtitle={`Week ${isoWeek(weekStart)} · ${formatWeekRange(weekStart)}`} />

      <div className="mb-5 flex flex-wrap items-center gap-2 sm:mb-6">
        <IconButton label="Vorige week" variant="secondary" onClick={() => goWeek(-1)}>
          <ChevronLeft className="size-5" />
        </IconButton>
        <IconButton label="Volgende week" variant="secondary" onClick={() => goWeek(1)}>
          <ChevronRight className="size-5" />
        </IconButton>
        {!isCurrentWeek && (
          <Button size="sm" variant="ghost" onClick={() => navigate('/planner', { replace: true })}>
            Deze week
          </Button>
        )}
        <div className="flex-1" />
        <Button variant="primary" className="max-sm:w-full" icon={<ShoppingBasket className="size-[18px]" />} disabled={!plannedCount} onClick={generate}>
          {selected.size ? `Boodschappen voor ${selected.size} ${selected.size === 1 ? 'dag' : 'dagen'}` : 'Boodschappen voor de week'}
        </Button>
      </div>

      {entries && !plannedCount && <div className="mb-4"><Notice>Kies een dag om een gerecht te plannen. Daarna maak je hier je boodschappenlijst.</Notice></div>}
      {entries === undefined ? <LoadingState /> : (
        <ul className="grid gap-3 xl:grid-cols-7 xl:gap-2.5 2xl:gap-3" aria-label="Dagen van de week">
          {days.map((day) => {
            const key = toDateKey(day);
            const dayEntries = entries.filter((e) => e.date === key).sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
            const isToday = key === todayKey;
            return (
              <li key={key} className={cx('card min-w-0 px-3.5 py-3 sm:px-4 xl:min-h-63 xl:px-2.5 2xl:px-3', isToday && 'ring-1 ring-accent/40')}>
                <div className="flex min-w-0 items-center gap-2">
                  {dayEntries.length > 0 && (
                    <label className="order-last grid size-8 shrink-0 cursor-pointer place-items-center xl:size-7">
                      <input
                        type="checkbox"
                        className="peer sr-only"
                        aria-label={`${formatDay(day, { weekday: 'long' })} kiezen voor de boodschappenlijst`}
                        checked={selected.has(key)}
                        onChange={() =>
                          setSelected((s) => {
                            const n = new Set(s);
                            if (n.has(key)) n.delete(key);
                            else n.add(key);
                            return n;
                          })
                        }
                      />
                      <CheckIndicator checked={selected.has(key)} className="size-[19px]" />
                    </label>
                  )}
                  <time dateTime={key} aria-current={isToday ? 'date' : undefined} className="flex min-w-0 flex-1 items-center gap-2.5 xl:items-start xl:gap-1.5">
                    <span className={cx('grid size-10 shrink-0 place-items-center rounded-xl text-[17px] font-extrabold tabular-nums xl:size-8 xl:rounded-lg xl:text-[14px]', isToday ? 'bg-accent text-accent-ink' : 'bg-surface-2 text-ink')}>
                      {day.getDate()}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[14px] font-extrabold xl:text-[11px]">
                        <span className="inline-block first-letter:uppercase xl:hidden">{formatDay(day, { weekday: 'long' })}</span>
                        <span className="hidden xl:inline">{formatDay(day, { weekday: 'short' })}</span>
                      </span>
                      <span className="block text-[12px] font-semibold text-ink-3 xl:text-[11px]">{isToday && <span className="xl:hidden">Vandaag</span>}<span className={isToday ? 'hidden xl:inline' : undefined}>{formatDay(day, { month: 'short' })}</span></span>
                    </span>
                  </time>
                  <div className="xl:hidden">
                    <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => setPicker({ date: key })}>Toevoegen</Button>
                  </div>
                </div>
                {dayEntries.length > 0 && (
                  <ul className="mt-3 divide-y divide-line border-t border-line">
                    {dayEntries.map((e) => (
                      <PlanEntryRow key={e.id} entry={e} recipe={recipeMap.get(e.recipeId)} onReplace={() => setPicker({ date: key, replace: e })} />
                    ))}
                  </ul>
                )}
                <div className="mt-2 hidden xl:block">
                  <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} className="w-full text-accent xl:px-1" onClick={() => setPicker({ date: key })}>Toevoegen</Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <RecipePicker
        open={picker !== null}
        onClose={() => setPicker(null)}
        onPick={pick}
        title={picker?.replace ? 'Gerecht vervangen' : picker ? `Eten op ${formatDay(fromDateKey(picker.date), { weekday: 'long' })}` : 'Recept kiezen'}
      />
    </div>
  );
}
