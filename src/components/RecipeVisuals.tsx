import { BookOpen, Clock, Heart, Users } from 'lucide-react';
import type { Recipe } from '../types';
import { setFavorite } from '../db/repo';
import { formatDuration } from '../lib/duration';
import { toUserMessage } from '../lib/errors';
import { recipeTotalTime } from '../lib/recipeModel';
import { useImageUrl } from '../hooks/useImageUrl';
import { Link } from '../lib/router';
import { useFeedback } from './feedback';
import { IconButton, cx } from './ui';

const TILES = ['bg-tile-1', 'bg-tile-2', 'bg-tile-3', 'bg-tile-4', 'bg-tile-5'];

function tileClass(seed: string): string {
  let hash = 0;
  for (const character of seed) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return TILES[hash % TILES.length];
}

function initials(title: string): string {
  const words = title.trim().split(/\s+/).filter((word) => /\p{L}/u.test(word));
  if (!words.length) return '·';
  return (words[0][0] + (words[1]?.[0] ?? '')).toUpperCase();
}

export function RecipeThumb({ recipe, className }: { recipe: Pick<Recipe, 'id' | 'title' | 'imageId'>; className?: string }) {
  const url = useImageUrl(recipe.imageId);
  if (url) return <img src={url} alt="" className={cx('object-cover', className)} loading="lazy" decoding="async" />;
  return (
    <div aria-hidden className={cx('grid place-items-center font-extrabold text-ink-2', tileClass(recipe.id), className)}>
      {initials(recipe.title)}
    </div>
  );
}

export function RecipeCoverFallback({ recipe, className }: { recipe: Pick<Recipe, 'id'>; className?: string }) {
  return (
    <div aria-hidden className={cx('grid place-items-center text-ink-3', tileClass(recipe.id), className)}>
      <BookOpen strokeWidth={1.15} className="size-[26%] max-h-18 max-w-18 opacity-65" />
    </div>
  );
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
          <span className="sr-only">Total time </span>
          {formatDuration(time)}
        </span>
      )}
      {recipe.servings && (
        <span className="inline-flex items-center gap-1">
          <Users className="size-3.5" aria-hidden />
          {recipe.servings} <span className="sr-only">servings</span>
        </span>
      )}
      {reference && <span className="max-w-full truncate">{reference}</span>}
    </div>
  );
}

function FavoriteButton({ recipe, overlay = false }: { recipe: Recipe; overlay?: boolean }) {
  const { toast } = useFeedback();
  const action = recipe.favorite ? 'Remove from favourites' : 'Add to favourites';
  return (
    <IconButton
      label={action + ': ' + (recipe.title || 'Untitled recipe')}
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
    <article className="relative min-w-0">
      <Link to={'/recipe/' + recipe.id} className="group block rounded-2xl">
        <div className="aspect-[5/4] overflow-hidden rounded-2xl bg-surface-2 sm:rounded-[1.25rem]">
          {url ? (
            <img src={url} alt="" loading="lazy" decoding="async" className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.025]" />
          ) : <RecipeCoverFallback recipe={recipe} className="size-full" />}
        </div>
        <div className="px-0.5 pt-2.5 sm:pt-3">
          <h2 className="line-clamp-2 text-[16px] leading-snug font-extrabold tracking-[-0.035em] [overflow-wrap:anywhere] group-hover:text-accent sm:text-[20px]">
            {recipe.title || 'Untitled recipe'}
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
            {recipe.title || 'Untitled recipe'}
          </h2>
          <MetaLine recipe={recipe} />
        </div>
      </Link>
      <FavoriteButton recipe={recipe} />
    </article>
  );
}
