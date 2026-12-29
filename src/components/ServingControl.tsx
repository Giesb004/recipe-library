import { Minus, Plus, RotateCcw } from 'lucide-react';
import { IconButton, cx } from './ui';

export function ServingControl({
  value,
  base,
  onChange,
  large = false,
}: {
  value: number;
  base: number;
  onChange: (value: number) => void;
  large?: boolean;
}) {
  const changed = value !== base;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className={cx('inline-flex items-center gap-1 rounded-xl bg-surface-2', large ? 'p-1.5' : 'p-1')}>
        <IconButton label="Minder personen" size="md" className="rounded-lg bg-surface text-ink shadow-soft" disabled={value <= 1} onClick={() => onChange(Math.max(1, value - 1))}>
          <Minus className="size-4" />
        </IconButton>
        <output aria-live="polite" className={cx('min-w-[5.75rem] text-center font-extrabold tabular-nums', large ? 'text-[17px]' : 'text-[14px]')}>
          {value} {value === 1 ? 'persoon' : 'personen'}
        </output>
        <IconButton label="Meer personen" size="md" className="rounded-lg bg-surface text-ink shadow-soft" disabled={value >= 99} onClick={() => onChange(Math.min(99, value + 1))}>
          <Plus className="size-4" />
        </IconButton>
      </div>
      {changed && (
        <button
          type="button"
          onClick={() => onChange(base)}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-bold text-accent hover:bg-accent-soft"
        >
          <RotateCcw className="size-3.5" aria-hidden /> Terug naar {base}
        </button>
      )}
    </div>
  );
}
