import { AlertTriangle } from 'lucide-react';
import type { Recipe } from '../types';
import { displayIngredient } from '../lib/scaling';
import { CheckIndicator, cx } from './ui';

export function IngredientList({
  recipe,
  factor,
  checked,
  onToggle,
  large = false,
}: {
  recipe: Recipe;
  factor: number;
  checked?: Set<string>;
  onToggle?: (id: string) => void;
  large?: boolean;
}) {
  const nonEmpty = recipe.ingredientGroups.filter((g) => g.ingredients.length > 0);
  if (!nonEmpty.length) return <p className="text-[15px] text-ink-3">Nog geen ingrediënten.</p>;
  return (
    <div className="space-y-5">
      {nonEmpty.map((group) => (
        <div key={group.id}>
          {group.name && <h3 className={cx('mb-1.5 font-extrabold text-ink', large ? 'text-[19px]' : 'text-[16px]')}>{group.name}</h3>}
          <ul className="divide-y divide-line/70">
            {group.ingredients.map((ing) => {
              const d = displayIngredient(ing, factor, recipe.language);
              const isChecked = checked?.has(ing.id) ?? false;
              const content = (
                <>
                  <span className={cx('min-w-0 flex-1', isChecked && 'text-ink-3 line-through decoration-ink-3/60')}>
                    {d.amount && <span className="font-extrabold tabular-nums">{d.amount} </span>}
                    <span>{d.name}</span>
                    {d.note && <span className="text-ink-3">, {d.note}</span>}
                    {!ing.scalable && factor !== 1 && ing.quantity !== null && (
                      <span className="ml-1.5 text-[12px] text-ink-3">(niet omgerekend)</span>
                    )}
                  </span>
                  {ing.warning && (
                    <span title={ing.warning} className="shrink-0 text-warn">
                      <AlertTriangle className="size-4" aria-hidden />
                      <span className="sr-only">Controleren: {ing.warning}</span>
                    </span>
                  )}
                </>
              );
              if (!onToggle) {
                return (
                  <li key={ing.id} className={cx('flex items-start gap-3 leading-snug', large ? 'py-3 text-[19px]' : 'py-2.5 text-[16px]')}>
                    <span className="mt-[0.55em] size-1.5 shrink-0 rounded-full bg-accent" aria-hidden />
                    {content}
                  </li>
                );
              }
              return (
                <li key={ing.id}>
                  <label className={cx('flex min-h-12 cursor-pointer items-start gap-3 leading-relaxed', large ? 'py-3.5 text-[20px]' : 'py-3 text-[15px] sm:text-[16px]')}>
                    <input type="checkbox" className="peer sr-only" checked={isChecked} onChange={() => onToggle(ing.id)} />
                    <CheckIndicator checked={isChecked} className={large ? 'mt-1' : 'mt-0.5'} />
                    {content}
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
