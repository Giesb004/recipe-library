import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import {
  ArrowLeft,
  CalendarPlus,
  ChefHat,
  Clock,
  Copy,
  Heart,
  ImagePlus,
  MoreHorizontal,
  Pencil,
  ShoppingBasket,
  Trash2,
  Users,
} from 'lucide-react';
import { db } from '../db/db';
import { CoverAttribution } from '../components/CoverAttribution';
import { CoverSearchDialog } from '../components/CoverSearchDialog';
import {
  addRecipesToShoppingList,
  addToPlan,
  deleteRecipe,
  duplicateRecipe,
  setFavorite,
  setRecipePhoto,
  setRecipeServings,
} from '../db/repo';
import { Dialog } from '../components/Dialog';
import { useFeedback } from '../components/feedback';
import { IngredientList } from '../components/IngredientList';
import { hyphenation, RecipeCoverFallback } from '../components/RecipeVisuals';
import { ServingControl } from '../components/ServingControl';
import { Button, EmptyState, IconButton, LoadingState, Notice, Segmented, Tag, cx } from '../components/ui';
import { useImageUrl } from '../hooks/useImageUrl';
import { formatDay, fromDateKey, toDateKey } from '../lib/dates';
import { formatDuration } from '../lib/duration';
import { toUserMessage } from '../lib/errors';
import { goBack, Link, navigate } from '../lib/router';
import { recipeTotalTime } from '../lib/recipeModel';
import { canScale, scaleFactor } from '../lib/scaling';
import type { Recipe } from '../types';

function RecipeSummary({ recipe }: { recipe: Recipe }) {
  const total = recipeTotalTime(recipe);
  const items = [
    ['Voorbereiden', recipe.prepTime],
    ['Koken', recipe.cookTime],
  ].filter((x): x is [string, number] => typeof x[1] === 'number' && x[1] > 0);
  if (!total && !recipe.servings && !items.length) return null;
  return (
    <div className="space-y-2 text-[14px]">
      <div className="flex flex-wrap gap-x-5 gap-y-2 font-bold text-ink-2">
        {total && <span className="inline-flex items-center gap-2"><Clock className="size-4 text-accent" aria-hidden /><span className="sr-only">Totale tijd </span>{formatDuration(total)}</span>}
        {recipe.servings && <span className="inline-flex items-center gap-2"><Users className="size-4 text-accent" aria-hidden />{recipe.servings} {recipe.servings === 1 ? 'persoon' : 'personen'}</span>}
      </div>
      {items.length > 0 && (
        <dl className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-ink-3">
          {items.map(([label, minutes]) => (
            <div key={label} className="flex gap-1.5"><dt>{label}</dt><dd className="font-bold">{formatDuration(minutes)}</dd></div>
          ))}
        </dl>
      )}
    </div>
  );
}

function MissingServings({ recipe }: { recipe: Recipe }) {
  const [value, setValue] = useState('');
  const { toast } = useFeedback();
  const n = Number(value);
  const valid = Number.isInteger(n) && n > 0 && n <= 99;
  return (
    <Notice tone="info" icon={<Users className="size-5" aria-hidden />}>
      <p className="mb-2">Voor hoeveel personen is dit recept? Vul het in om de hoeveelheden te kunnen omrekenen.</p>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid) return;
          setRecipeServings(recipe.id, n)
            .then(() => toast('Aantal personen opgeslagen'))
            .catch((err: unknown) => toast(toUserMessage(err), 'error'));
        }}
      >
        <input
          className="field h-10 w-24"
          inputMode="numeric"
          type="number"
          min={1}
          max={99}
          placeholder="bijv. 4"
          aria-label="Oorspronkelijk aantal personen"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <Button type="submit" size="sm" variant="primary" disabled={!valid} className="h-10">
          Opslaan
        </Button>
      </form>
    </Notice>
  );
}

function PlanDialog({ recipe, servings, onClose }: { recipe: Recipe; servings: number; onClose: () => void }) {
  const [date, setDate] = useState(() => toDateKey(new Date()));
  const [count, setCount] = useState(servings);
  const { toast } = useFeedback();
  return (
    <Dialog
      open
      onClose={onClose}
      title="In weekplanner zetten"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Annuleren
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              addToPlan(date, recipe.id, count)
                .then(() => {
                  onClose();
                  toast(`Gepland voor ${formatDay(fromDateKey(date), { weekday: 'long', day: 'numeric', month: 'long' })}`, 'success', {
                    label: 'Bekijken',
                    onClick: () => navigate(`/planner?week=${date}`),
                  });
                })
                .catch((err: unknown) => toast(toUserMessage(err), 'error'));
            }}
          >
            Inplannen
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <label className="block">
          <span className="label">Dag</span>
          <input type="date" className="field" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} required />
        </label>
        <div>
          <span className="label">Personen</span>
          <ServingControl value={count} base={recipe.servings ?? count} onChange={setCount} />
        </div>
      </div>
    </Dialog>
  );
}

export function RecipeDetailPage({ recipeId }: { recipeId: string }) {
  const recipe = useLiveQuery(() => db.recipes.get(recipeId).then((r) => r ?? null), [recipeId]);
  const imageUrl = useImageUrl(recipe?.imageId);
  const { toast, confirm } = useFeedback();
  const [servings, setServings] = useState<number | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [tab, setTab] = useState<'ingredients' | 'steps'>('ingredients');
  const [checked, setChecked] = useState<Set<string>>(() => new Set());

  if (recipe === undefined) return <LoadingState />;
  if (recipe === null) {
    return (
      <EmptyState icon={<ChefHat className="size-7" />} title="Recept niet gevonden" action={<Button onClick={() => navigate('/')}>Terug naar recepten</Button>}>
        Misschien is het verwijderd.
      </EmptyState>
    );
  }

  const scalable = canScale(recipe);
  const selected = servings ?? recipe.servings ?? 1;
  const factor = scalable ? scaleFactor(recipe.servings, selected) : 1;

  const addToShopping = () => {
    addRecipesToShoppingList([
      {
        recipe,
        servings: scalable ? selected : null,
        subtitle: scalable ? `${selected} ${selected === 1 ? 'persoon' : 'personen'}` : null,
        sourceKey: `recipe:${recipe.id}`,
      },
    ])
      .then(({ updated }) =>
        toast(updated ? 'Boodschappenlijst bijgewerkt' : 'Op je boodschappenlijst gezet', 'success', { label: 'Bekijken', onClick: () => navigate('/shopping') }),
      )
      .catch((err: unknown) => toast(toUserMessage(err), 'error'));
  };

  const remove = async () => {
    setMenuOpen(false);
    const ok = await confirm({
      title: 'Recept verwijderen?',
      message: (
        <>
          <strong className="text-ink">{recipe.title}</strong> wordt voorgoed verwijderd, ook uit je weekplanner. Dit kun je niet ongedaan maken.
        </>
      ),
      confirmLabel: 'Verwijderen',
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteRecipe(recipe.id);
      toast('Recept verwijderd');
      navigate('/', { replace: true });
    } catch (err) {
      toast(toUserMessage(err), 'error');
    }
  };

  const duplicate = async () => {
    setMenuOpen(false);
    try {
      const copy = await duplicateRecipe(recipe.id);
      toast('Recept gekopieerd');
      navigate(`/recipe/${copy.id}/edit`);
    } catch (err) {
      toast(toUserMessage(err), 'error');
    }
  };

  return (
    <article className="animate-fade-in pb-20 md:pb-0">
      <div className="relative -mx-(--app-gutter) md:mx-0 md:pt-6">
        {/* On phones these buttons float over the photo and stay in reach while scrolling. */}
        <div className="fixed inset-x-0 top-0 z-20 flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),0.75rem)] md:static md:mb-5 md:px-0 md:pt-0">
          <IconButton label="Terug" variant="secondary" className="shadow-soft" onClick={() => goBack('/')}>
            <ArrowLeft className="size-5" />
          </IconButton>
          <div className="flex-1" />
          <IconButton
            label={recipe.favorite ? 'Uit favorieten halen' : 'Aan favorieten toevoegen'}
            variant="secondary"
            className="shadow-soft"
            aria-pressed={recipe.favorite}
            onClick={() => void setFavorite(recipe.id, !recipe.favorite).catch((err: unknown) => toast(toUserMessage(err), 'error'))}
          >
            <Heart className={recipe.favorite ? 'size-5 fill-current text-danger' : 'size-5'} />
          </IconButton>
          <IconButton label="Recept bewerken" variant="secondary" className="shadow-soft" onClick={() => navigate(`/recipe/${recipe.id}/edit`)}>
            <Pencil className="size-5" />
          </IconButton>
          <IconButton label="Meer acties" variant="secondary" className="shadow-soft" onClick={() => setMenuOpen(true)}>
            <MoreHorizontal className="size-5" />
          </IconButton>
        </div>

        <header className="grid items-center md:gap-6 lg:grid-cols-2 lg:gap-10">
          <figure className="relative m-0 min-w-0">
            <div className="overflow-hidden bg-surface-2 md:rounded-3xl">
              {imageUrl ? (
                <img src={imageUrl} alt="" fetchPriority="high" className="aspect-[5/4] max-h-[26rem] w-full object-cover md:aspect-[16/9] lg:aspect-[5/4] lg:max-h-none" />
              ) : <RecipeCoverFallback recipe={recipe} className="h-52 w-full md:h-64 lg:aspect-[5/4] lg:h-auto" />}
            </div>
            {!recipe.imageId && (
              <Button size="sm" className="absolute right-4 bottom-10 shadow-soft md:bottom-4" icon={<ImagePlus className="size-4" />} onClick={() => setPhotoOpen(true)}>
                Foto toevoegen
              </Button>
            )}
          </figure>

          <div className="relative -mt-6 min-w-0 space-y-3.5 rounded-t-3xl bg-canvas px-(--app-gutter) pt-5 md:mt-0 md:space-y-5 md:rounded-none md:px-0 md:pt-0">
            <h1 lang={hyphenation(recipe)} className="page-title break-words hyphens-auto">{recipe.title || 'Naamloos recept'}</h1>
            <RecipeSummary recipe={recipe} />
            {(recipe.categories.length > 0 || recipe.tags.length > 0) && (
              <div className="flex flex-wrap gap-1.5">
                {recipe.categories.map((category) => <Tag key={'category-' + category}>{category}</Tag>)}
                {recipe.tags.map((tag) => <Tag key={'tag-' + tag}>#{tag}</Tag>)}
              </div>
            )}
            <div className="flex max-w-lg flex-wrap gap-2">
              {/* Always in reach on phones, just above the navigation. */}
              <div className="fixed inset-x-0 bottom-[calc(var(--nav-height)+env(safe-area-inset-bottom))] z-20 bg-linear-to-t from-canvas from-60% to-transparent px-(--app-gutter) pt-6 pb-3 md:static md:w-full md:bg-none md:p-0">
                <Button variant="primary" size="lg" className="w-full shadow-overlay md:shadow-none" icon={<ChefHat className="size-5" />} onClick={() => navigate(`/recipe/${recipe.id}/cook`)}>
                  Start met koken
                </Button>
              </div>
              <Button variant="soft" className="flex-1 md:h-12" icon={<ShoppingBasket className="size-[18px]" />} onClick={addToShopping}>Boodschappen</Button>
              <Button variant="soft" className="flex-1 md:h-12" icon={<CalendarPlus className="size-[18px]" />} onClick={() => setPlanOpen(true)}>Plannen</Button>
            </div>
          </div>
        </header>
      </div>

      <div className="mt-6 lg:hidden">
        <Segmented
          label="Onderdeel van het recept"
          value={tab}
          onChange={setTab}
          className="w-full [&>button]:min-h-11 [&>button]:flex-1 [&>button]:text-[15px]"
          options={[
            { value: 'ingredients', label: 'Ingrediënten' },
            { value: 'steps', label: 'Bereiding' },
          ]}
        />
      </div>

      <div className="mt-5 grid gap-8 lg:mt-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-10">
        <section aria-labelledby="ingredients-heading" className={cx('min-w-0 lg:block lg:rounded-2xl lg:bg-surface lg:shadow-soft lg:self-start lg:p-6', tab !== 'ingredients' && 'hidden')}>
          <h2 id="ingredients-heading" className="section-title mb-4 max-lg:sr-only">Ingrediënten</h2>
          <div className="mb-3">
            {scalable ? (
              <ServingControl value={selected} base={recipe.servings as number} onChange={setServings} />
            ) : (
              <MissingServings recipe={recipe} />
            )}
          </div>
          <IngredientList recipe={recipe} factor={factor} checked={checked} onToggle={(id) => setChecked((previous) => {
            const next = new Set(previous);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
          })} />
        </section>

        <section aria-labelledby="steps-heading" className={cx('min-w-0 lg:block lg:pt-6', tab !== 'steps' && 'hidden')}>
          <h2 id="steps-heading" className="section-title mb-5 max-lg:sr-only">Bereiding</h2>
          {recipe.steps.length === 0 ? (
            <p className="text-[15px] text-ink-3">Nog geen stappen.</p>
          ) : (
            <ol className="space-y-6">
              {recipe.steps.map((step, i) => (
                <li key={step.id} className="flex gap-4">
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-[15px] font-extrabold text-accent-ink">{i + 1}</span>
                  <p className="pt-1 text-[17px] leading-[1.65] whitespace-pre-line [overflow-wrap:anywhere]">{step.text}</p>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      {recipe.notes.trim() && (
        <section className="mt-8 rounded-2xl bg-warn-soft px-4 py-4 sm:px-6" aria-labelledby="notes-heading">
          <h2 id="notes-heading" className="section-title mb-2">Notities</h2>
          <p className="text-[15px] leading-relaxed whitespace-pre-line">{recipe.notes}</p>
        </section>
      )}
      {imageUrl && recipe.coverCredit && <div className="mt-6 -mx-3"><CoverAttribution credit={recipe.coverCredit} /></div>}

      <Dialog open={menuOpen} onClose={() => setMenuOpen(false)} title="Meer acties">
        <div className="-mx-2 flex flex-col pb-2">
          <Link to={`/recipe/${recipe.id}/edit`} className="flex h-12 items-center gap-3 rounded-xl px-3 text-[16px] hover:bg-surface-2" onClick={() => setMenuOpen(false)}>
            <Pencil className="size-5 text-ink-3" aria-hidden /> Bewerken
          </Link>
          <button
            type="button"
            className="flex h-12 items-center gap-3 rounded-xl px-3 text-left text-[16px] hover:bg-surface-2"
            onClick={() => {
              setMenuOpen(false);
              setPhotoOpen(true);
            }}
          >
            <ImagePlus className="size-5 text-ink-3" aria-hidden /> {recipe.imageId ? 'Andere foto kiezen' : 'Foto toevoegen'}
          </button>
          <button type="button" className="flex h-12 items-center gap-3 rounded-xl px-3 text-left text-[16px] hover:bg-surface-2" onClick={() => void duplicate()}>
            <Copy className="size-5 text-ink-3" aria-hidden /> Kopie maken
          </button>
          <button
            type="button"
            className="flex h-12 items-center gap-3 rounded-xl px-3 text-left text-[16px] hover:bg-surface-2"
            onClick={() => {
              setMenuOpen(false);
              setPlanOpen(true);
            }}
          >
            <CalendarPlus className="size-5 text-ink-3" aria-hidden /> In weekplanner zetten
          </button>
          <button type="button" className="flex h-12 items-center gap-3 rounded-xl px-3 text-left text-[16px] text-danger hover:bg-danger-soft" onClick={() => void remove()}>
            <Trash2 className="size-5" aria-hidden /> Verwijderen
          </button>
        </div>
      </Dialog>
      {photoOpen && (
        <CoverSearchDialog
          title={recipe.title}
          language={recipe.language}
          onClose={() => setPhotoOpen(false)}
          onSelect={(imageId, credit) => {
            setPhotoOpen(false);
            setRecipePhoto(recipe.id, imageId, credit)
              .then(() => toast('Foto opgeslagen'))
              .catch((err: unknown) => toast(toUserMessage(err), 'error'));
          }}
        />
      )}
      {planOpen && <PlanDialog recipe={recipe} servings={selected} onClose={() => setPlanOpen(false)} />}
    </article>
  );
}
