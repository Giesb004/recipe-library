import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import {
  ArrowLeft,
  CalendarPlus,
  ChefHat,
  Clock,
  Copy,
  Heart,
  MoreHorizontal,
  Pencil,
  ShoppingBasket,
  Trash2,
  Users,
} from 'lucide-react';
import { db } from '../db/db';
import { CoverAttribution } from '../components/CoverAttribution';
import {
  addRecipesToShoppingList,
  addToPlan,
  deleteRecipe,
  duplicateRecipe,
  setFavorite,
  setRecipeServings,
} from '../db/repo';
import { Dialog } from '../components/Dialog';
import { useFeedback } from '../components/feedback';
import { IngredientList } from '../components/IngredientList';
import { RecipeCoverFallback } from '../components/RecipeVisuals';
import { ServingControl } from '../components/ServingControl';
import { Button, EmptyState, IconButton, LoadingState, Notice, Tag } from '../components/ui';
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
    ['Prep', recipe.prepTime],
    ['Cook', recipe.cookTime],
  ].filter((x): x is [string, number] => typeof x[1] === 'number' && x[1] > 0);
  if (!total && !recipe.servings && !items.length) return null;
  return (
    <div className="space-y-2 text-[14px]">
      <div className="flex flex-wrap gap-x-5 gap-y-2 font-bold text-ink-2">
        {total && <span className="inline-flex items-center gap-2"><Clock className="size-4 text-accent" aria-hidden /><span className="sr-only">Total time </span>{formatDuration(total)}</span>}
        {recipe.servings && <span className="inline-flex items-center gap-2"><Users className="size-4 text-accent" aria-hidden />{recipe.servings} {recipe.servings === 1 ? 'serving' : 'servings'}</span>}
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
      <p className="mb-2">The original number of servings is unknown. Set it to enable the serving calculator.</p>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid) return;
          setRecipeServings(recipe.id, n)
            .then(() => toast('Servings saved'))
            .catch((err: unknown) => toast(toUserMessage(err), 'error'));
        }}
      >
        <input
          className="field h-10 w-24"
          inputMode="numeric"
          type="number"
          min={1}
          max={99}
          placeholder="e.g. 4"
          aria-label="Original number of servings"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <Button type="submit" size="sm" variant="primary" disabled={!valid} className="h-10">
          Save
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
      title="Add to week planner"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              addToPlan(date, recipe.id, count)
                .then(() => {
                  onClose();
                  toast(`Planned for ${formatDay(fromDateKey(date), { weekday: 'long', day: 'numeric', month: 'long' })}`, 'success', {
                    label: 'View',
                    onClick: () => navigate(`/planner?week=${date}`),
                  });
                })
                .catch((err: unknown) => toast(toUserMessage(err), 'error'));
            }}
          >
            Add dinner
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <label className="block">
          <span className="label">Day</span>
          <input type="date" className="field" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} required />
        </label>
        <div>
          <span className="label">Servings</span>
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
  const [planOpen, setPlanOpen] = useState(false);
  const [checked, setChecked] = useState<Set<string>>(() => new Set());

  if (recipe === undefined) return <LoadingState />;
  if (recipe === null) {
    return (
      <EmptyState icon={<ChefHat className="size-7" />} title="Recipe not found" action={<Button onClick={() => navigate('/')}>Back to recipes</Button>}>
        It may have been deleted.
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
        subtitle: scalable ? `${selected} servings` : null,
        sourceKey: `recipe:${recipe.id}`,
      },
    ])
      .then(({ updated }) =>
        toast(updated ? 'Shopping list updated' : 'Added to shopping list', 'success', { label: 'View', onClick: () => navigate('/shopping') }),
      )
      .catch((err: unknown) => toast(toUserMessage(err), 'error'));
  };

  const remove = async () => {
    setMenuOpen(false);
    const ok = await confirm({
      title: 'Delete recipe?',
      message: (
        <>
          <strong className="text-ink">{recipe.title}</strong> will be permanently deleted, including its planned dinners and cooking progress. This cannot be undone.
        </>
      ),
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteRecipe(recipe.id);
      toast('Recipe deleted');
      navigate('/', { replace: true });
    } catch (err) {
      toast(toUserMessage(err), 'error');
    }
  };

  const duplicate = async () => {
    setMenuOpen(false);
    try {
      const copy = await duplicateRecipe(recipe.id);
      toast('Recipe duplicated');
      navigate(`/recipe/${copy.id}/edit`);
    } catch (err) {
      toast(toUserMessage(err), 'error');
    }
  };

  return (
    <article className="animate-fade-in">
      <div className="sticky top-0 z-20 -mx-(--app-gutter) mb-2 flex items-center gap-1 bg-canvas/95 px-3 pt-[max(env(safe-area-inset-top),0.6rem)] pb-2 backdrop-blur-md md:static md:mx-0 md:mb-5 md:bg-transparent md:px-0 md:pt-6 md:backdrop-blur-none">
        <IconButton label="Back" onClick={() => goBack('/')}>
          <ArrowLeft className="size-5" />
        </IconButton>
        <div className="flex-1" />
        <IconButton
          label={recipe.favorite ? 'Remove from favourites' : 'Add to favourites'}
          aria-pressed={recipe.favorite}
          onClick={() => void setFavorite(recipe.id, !recipe.favorite).catch((err: unknown) => toast(toUserMessage(err), 'error'))}
        >
          <Heart className={recipe.favorite ? 'size-5 fill-current text-danger' : 'size-5'} />
        </IconButton>
        <IconButton label="Edit recipe" onClick={() => navigate(`/recipe/${recipe.id}/edit`)}>
          <Pencil className="size-5" />
        </IconButton>
        <IconButton label="More actions" onClick={() => setMenuOpen(true)}>
          <MoreHorizontal className="size-5" />
        </IconButton>
      </div>

      <header className="mb-8 grid items-center gap-5 md:mb-10 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] lg:gap-9 xl:gap-13">
        <figure className="m-0 min-w-0">
          <div className="overflow-hidden rounded-[1.3rem] bg-surface-2 sm:rounded-[1.65rem]">
            {imageUrl ? (
              <img src={imageUrl} alt="" fetchPriority="high" className="aspect-[4/3] max-h-[28rem] w-full object-cover sm:aspect-[16/10] lg:aspect-[5/4]" />
            ) : <RecipeCoverFallback recipe={recipe} className="aspect-[2.4] w-full lg:aspect-[5/4]" />}
          </div>
          {imageUrl && recipe.coverCredit && <figcaption><CoverAttribution credit={recipe.coverCredit} /></figcaption>}
        </figure>

        <div className="min-w-0 space-y-4 sm:space-y-5">
          <h1 className="page-title lg:text-[clamp(2rem,4vw,3.8rem)]">{recipe.title || 'Untitled recipe'}</h1>
          <RecipeSummary recipe={recipe} />
          {(recipe.categories.length > 0 || recipe.tags.length > 0) && (
            <div className="flex flex-wrap gap-1.5">
              {recipe.categories.map((category) => <Tag key={'category-' + category}>{category}</Tag>)}
              {recipe.tags.map((tag) => <Tag key={'tag-' + tag}>#{tag}</Tag>)}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="lg" className="w-full min-[440px]:w-auto" icon={<ChefHat className="size-5" />} onClick={() => navigate(`/recipe/${recipe.id}/cook`)}>
              Start cooking
            </Button>
            <Button className="flex-1 min-[440px]:flex-none" icon={<ShoppingBasket className="size-[18px]" />} onClick={addToShopping}>Shopping list</Button>
            <Button className="flex-1 min-[440px]:flex-none" icon={<CalendarPlus className="size-[18px]" />} onClick={() => setPlanOpen(true)}>Plan</Button>
          </div>
        </div>
      </header>

      <div className="grid gap-9 border-t border-line pt-7 sm:gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-12 lg:pt-9 xl:gap-16">
        <section aria-labelledby="ingredients-heading" className="min-w-0 lg:self-start">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 id="ingredients-heading" className="section-title">
              Ingredients
            </h2>
          </div>
          <div className="mb-4">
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

        <section aria-labelledby="steps-heading">
          <h2 id="steps-heading" className="section-title mb-5">
            Preparation
          </h2>
          {recipe.steps.length === 0 ? (
            <p className="text-[15px] text-ink-3">No steps yet.</p>
          ) : (
            <ol className="space-y-6">
              {recipe.steps.map((step, i) => (
                <li key={step.id} className="flex gap-4">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-[14px] font-extrabold text-accent">{i + 1}</span>
                  <p className="pt-1 text-[16px] leading-[1.75] whitespace-pre-line [overflow-wrap:anywhere]">{step.text}</p>
                </li>
              ))}
            </ol>
          )}

          {recipe.notes.trim() && (
            <div className="mt-8">
              <h2 className="section-title mb-3">Notes</h2>
              <p className="rounded-2xl bg-surface-2 px-4 py-3 text-[15px] leading-relaxed whitespace-pre-line text-ink-2">{recipe.notes}</p>
            </div>
          )}
        </section>
      </div>

      <Dialog open={menuOpen} onClose={() => setMenuOpen(false)} title="Recipe actions">
        <div className="-mx-2 flex flex-col pb-2">
          <Link to={`/recipe/${recipe.id}/edit`} className="flex h-12 items-center gap-3 rounded-xl px-3 text-[16px] hover:bg-surface-2" onClick={() => setMenuOpen(false)}>
            <Pencil className="size-5 text-ink-3" aria-hidden /> Edit
          </Link>
          <button type="button" className="flex h-12 items-center gap-3 rounded-xl px-3 text-left text-[16px] hover:bg-surface-2" onClick={() => void duplicate()}>
            <Copy className="size-5 text-ink-3" aria-hidden /> Duplicate
          </button>
          <button
            type="button"
            className="flex h-12 items-center gap-3 rounded-xl px-3 text-left text-[16px] hover:bg-surface-2"
            onClick={() => {
              setMenuOpen(false);
              setPlanOpen(true);
            }}
          >
            <CalendarPlus className="size-5 text-ink-3" aria-hidden /> Add to week planner
          </button>
          <button type="button" className="flex h-12 items-center gap-3 rounded-xl px-3 text-left text-[16px] text-danger hover:bg-danger-soft" onClick={() => void remove()}>
            <Trash2 className="size-5" aria-hidden /> Delete
          </button>
        </div>
      </Dialog>
      {planOpen && <PlanDialog recipe={recipe} servings={selected} onClose={() => setPlanOpen(false)} />}
    </article>
  );
}
