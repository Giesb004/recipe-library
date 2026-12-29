import {
  Beef, CakeSlice, Carrot, Clock, Cookie, CookingPot, Croissant, CupSoda, Dessert, Drumstick, EggFried, Fish, Hamburger, Heart,
  IceCreamBowl, Pizza, Salad, Sandwich, Shrimp, Soup, Users, Utensils, Wheat, type LucideIcon,
} from 'lucide-react';
import type { Recipe } from '../types';
import { setFavorite } from '../db/repo';
import { dishKind, type DishKind } from '../lib/dishKind';
import { formatDuration } from '../lib/duration';
import { toUserMessage } from '../lib/errors';
import { recipeTotalTime } from '../lib/recipeModel';
import { useImageUrl } from '../hooks/useImageUrl';
import { Link } from '../lib/router';
import { useFeedback } from './feedback';
import { IconButton, cx } from './ui';

const TILES: Record<DishKind, [LucideIcon, string]> = {
  soup: [Soup, 'bg-tile-1 text-tile-1-ink'],
  pizza: [Pizza, 'bg-tile-3 text-tile-3-ink'],
  salad: [Salad, 'bg-tile-2 text-tile-2-ink'],
  burger: [Hamburger, 'bg-tile-5 text-tile-5-ink'],
  sandwich: [Sandwich, 'bg-tile-5 text-tile-5-ink'],
  pancake: [Dessert, 'bg-tile-5 text-tile-5-ink'],
  cake: [CakeSlice, 'bg-tile-6 text-tile-6-ink'],
  cookie: [Cookie, 'bg-tile-1 text-tile-1-ink'],
  bread: [Croissant, 'bg-tile-1 text-tile-1-ink'],
  dessert: [IceCreamBowl, 'bg-tile-6 text-tile-6-ink'],
  drink: [CupSoda, 'bg-tile-4 text-tile-4-ink'],
  pasta: [Wheat, 'bg-tile-3 text-tile-3-ink'],
  curry: [CookingPot, 'bg-tile-1 text-tile-1-ink'],
  oven: [CookingPot, 'bg-tile-2 text-tile-2-ink'],
  shrimp: [Shrimp, 'bg-tile-4 text-tile-4-ink'],
  fish: [Fish, 'bg-tile-4 text-tile-4-ink'],
  chicken: [Drumstick, 'bg-tile-5 text-tile-5-ink'],
  meat: [Beef, 'bg-tile-3 text-tile-3-ink'],
  egg: [EggFried, 'bg-tile-5 text-tile-5-ink'],
  vegetable: [Carrot, 'bg-tile-2 text-tile-2-ink'],
  other: [Utensils, 'bg-tile-4 text-tile-4-ink'],
};

type CoverRecipe = Pick<Recipe, 'title' | 'categories' | 'tags'>;

/** Colourful stand-in for recipes without a photo, with an icon that fits the dish. */
export function RecipeCoverFallback({ recipe, className }: { recipe: CoverRecipe; className?: string }) {
  const [Icon, color] = TILES[dishKind(recipe)];
  return (
    <div aria-hidden className={cx('relative grid place-items-center overflow-hidden', color, className)}>
      <span className="absolute -top-1/4 -right-1/8 aspect-square w-3/5 rounded-full bg-current opacity-[0.07]" />
      <span className="absolute -bottom-1/3 -left-1/8 aspect-square w-1/2 rounded-full bg-current opacity-[0.07]" />
      <Icon strokeWidth={1.4} className="relative size-[42%] max-h-28 max-w-28" />
    </div>
  );
}

export function RecipeThumb({ recipe, className }: { recipe: CoverRecipe & Pick<Recipe, 'imageId'>; className?: string }) {
  const url = useImageUrl(recipe.imageId);
  if (url) return <img src={url} alt="" className={cx('object-cover', className)} loading="lazy" decoding="async" />;
  return <RecipeCoverFallback recipe={recipe} className={className} />;
}

/** Language for hyphenation, so long Dutch compounds break at a syllable. */
export function hyphenation(recipe: Pick<Recipe, 'language'>): string {
  return recipe.language === 'en' ? 'en' : 'nl';
}

function MetaLine({ recipe }: { recipe: Recipe }) {
  const time = recipeTotalTime(recipe);
  const category = recipe.categories[0];
  const tag = recipe.tags[0];
  const reference = category || (tag && '#' + tag);
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] font-semibold text-ink-3 sm:text-[13px]">
      {time !== null && (
        <span className="inline-flex items-center gap-1">
          <Clock className="size-3.5" aria-hidden />
          <span className="sr-only">Totale tijd </span>
          {formatDuration(time)}
        </span>
      )}
      {recipe.servings && (
        <span className="inline-flex items-center gap-1">
          <Users className="size-3.5" aria-hidden />
          {recipe.servings} <span className="sr-only">personen</span>
        </span>
      )}
      {reference && <span className="max-w-full truncate">{reference}</span>}
    </div>
  );
}

function FavoriteButton({ recipe, overlay = false }: { recipe: Recipe; overlay?: boolean }) {
  const { toast } = useFeedback();
  const action = recipe.favorite ? 'Uit favorieten halen' : 'Aan favorieten toevoegen';
  return (
    <IconButton
      label={action + ': ' + (recipe.title || 'Naamloos recept')}
      size="sm"
      aria-pressed={recipe.favorite}
      className={cx(overlay && 'absolute top-2 right-2 bg-surface/95 text-ink shadow-soft hover:bg-surface sm:top-3 sm:right-3')}
      onClick={() => void setFavorite(recipe.id, !recipe.favorite).catch((error: unknown) => toast(toUserMessage(error), 'error'))}
    >
      <Heart className={cx('size-[18px]', recipe.favorite && 'fill-danger text-danger')} strokeWidth={1.75} aria-hidden />
    </IconButton>
  );
}

export function RecipeCard({ recipe }: { recipe: Recipe }) {
  const url = useImageUrl(recipe.imageId);
  return (
    <article className="relative h-full min-w-0">
      <Link to={'/recipe/' + recipe.id} className="group card flex h-full flex-col overflow-hidden transition-shadow hover:shadow-overlay">
        <div className="aspect-square overflow-hidden bg-surface-2 sm:aspect-[4/3]">
          {url ? (
            <img src={url} alt="" loading="lazy" decoding="async" className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
          ) : <RecipeCoverFallback recipe={recipe} className="size-full" />}
        </div>
        <div className="px-3 pt-2.5 pb-3 sm:px-4 sm:pt-3 sm:pb-4">
          <h2 lang={hyphenation(recipe)} className="line-clamp-2 text-[15px] leading-snug font-extrabold tracking-[-0.02em] break-words hyphens-auto group-hover:text-accent sm:text-[18px]">
            {recipe.title || 'Naamloos recept'}
          </h2>
          <MetaLine recipe={recipe} />
        </div>
      </Link>
      <FavoriteButton recipe={recipe} overlay />
    </article>
  );
}

export function RecipeRow({ recipe }: { recipe: Recipe }) {
  return (
    <article className="flex items-center gap-2">
      <Link to={'/recipe/' + recipe.id} className="group flex min-w-0 flex-1 items-center gap-3 rounded-xl px-1 py-3 hover:bg-surface/60 sm:gap-4">
        <RecipeThumb recipe={recipe} className="size-16 shrink-0 rounded-xl text-[18px] sm:size-[4.75rem]" />
        <div className="min-w-0 flex-1">
          <h2 className="line-clamp-2 text-[16px] leading-snug font-extrabold tracking-tight [overflow-wrap:anywhere] group-hover:text-accent sm:text-[18px]">
            {recipe.title || 'Naamloos recept'}
          </h2>
          <MetaLine recipe={recipe} />
        </div>
      </Link>
      <FavoriteButton recipe={recipe} />
    </article>
  );
}
