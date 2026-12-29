import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Check, ClipboardCopy, ListRestart, MoreHorizontal, Pencil, Plus, Share2, ShoppingBasket, Trash2, UserPen, X } from 'lucide-react';
import { db } from '../db/db';
import {
  addManualShoppingItem,
  clearCheckedShoppingItems,
  clearShoppingList,
  removeShoppingGroup,
  removeShoppingItem,
  uncheckAllShoppingItems,
  updateShoppingItem,
} from '../db/repo';
import { Dialog } from '../components/Dialog';
import { useFeedback } from '../components/feedback';
import { Button, CheckIndicator, EmptyState, IconButton, LoadingState, PageHeader, cx } from '../components/ui';
import { toUserMessage } from '../lib/errors';
import { Link } from '../lib/router';
import { formatShoppingListText } from '../lib/shoppingList';
import type { ShoppingGroup, ShoppingItem } from '../types';

function ItemRow({ item }: { item: ShoppingItem }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(item.text);
  const { toast } = useFeedback();
  const fail = (err: unknown) => toast(toUserMessage(err), 'error');

  if (editing) {
    return (
      <li className="py-1.5">
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            updateShoppingItem(item.id, { text: text.trim() })
              .then(() => setEditing(false))
              .catch(fail);
          }}
        >
          <input className="field h-10 flex-1" value={text} autoFocus aria-label="Tekst van de boodschap" onChange={(e) => setText(e.target.value)} />
          <IconButton label="Boodschap opslaan" size="sm" variant="primary" type="submit">
            <Check className="size-4" />
          </IconButton>
          <IconButton
            label="Bewerken annuleren"
            size="sm"
            onClick={() => {
              setText(item.text);
              setEditing(false);
            }}
          >
            <X className="size-4" />
          </IconButton>
        </form>
      </li>
    );
  }

  return (
    <li className="group flex items-center gap-1">
      <label className="flex min-h-[3.15rem] min-w-0 flex-1 cursor-pointer items-center gap-3 py-2">
        <input
          type="checkbox"
          className="peer sr-only"
          checked={item.checked}
          onChange={() => void updateShoppingItem(item.id, { checked: !item.checked }).catch(fail)}
        />
        <CheckIndicator checked={item.checked} />
        <span className={cx('text-[15px] leading-relaxed [overflow-wrap:anywhere] sm:text-[16px]', item.checked && 'text-ink-3 line-through decoration-ink-3/60')}>{item.text}</span>
      </label>
      <IconButton label={`${item.text} bewerken`} size="sm" className="opacity-70 group-hover:opacity-100" onClick={() => setEditing(true)}>
        <Pencil className="size-4" />
      </IconButton>
      <IconButton label={`${item.text} verwijderen`} size="sm" className="opacity-70 group-hover:opacity-100" onClick={() => void removeShoppingItem(item.id).catch(fail)}>
        <X className="size-4" />
      </IconButton>
    </li>
  );
}

function GroupCard({ group, items }: { group: ShoppingGroup; items: ShoppingItem[] }) {
  const { toast, confirm } = useFeedback();
  const done = items.filter((i) => i.checked).length;
  return (
    <section className="card min-w-0 px-4 pt-4 pb-2 sm:px-5" aria-label={group.title}>
      <div className="flex items-start gap-2 border-b border-line pb-3">
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-2 text-[17px] font-extrabold tracking-tight">
            {group.manual && <UserPen className="size-4 text-accent" aria-hidden />}
            {group.recipeId && !group.manual ? (
              <Link to={`/recipe/${group.recipeId}`} className="truncate hover:underline">
                {group.title}
              </Link>
            ) : (
              <span className="truncate">{group.manual ? 'Extra boodschappen' : group.title}</span>
            )}
          </h2>
          <p className="mt-1 text-[13px] font-semibold text-ink-3">
            {group.manual ? 'Zelf toegevoegd' : group.subtitle ?? 'Uit recept'} · {done}/{items.length}
          </p>
        </div>
        <IconButton
          label={`${group.manual ? 'Extra boodschappen' : group.title} van de lijst halen`}
          size="sm"
          onClick={async () => {
            const ok = await confirm({
              title: 'Groep verwijderen?',
              message: `Alles van “${group.manual ? 'Extra boodschappen' : group.title}” (${items.length}) verdwijnt van de boodschappenlijst.`,
              confirmLabel: 'Verwijderen',
              danger: true,
            });
            if (ok) await removeShoppingGroup(group.id).catch((err: unknown) => toast(toUserMessage(err), 'error'));
          }}
        >
          <Trash2 className="size-4" />
        </IconButton>
      </div>
      <ul className="mt-1 divide-y divide-line/60">
        {items.map((item) => (
          <ItemRow key={item.id} item={item} />
        ))}
      </ul>
    </section>
  );
}

export function ShoppingPage() {
  const groups = useLiveQuery(() => db.shoppingGroups.toArray(), []);
  const items = useLiveQuery(() => db.shoppingItems.toArray(), []);
  const [newItem, setNewItem] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const { toast, confirm } = useFeedback();

  if (!groups || !items) return <LoadingState />;
  const sortedGroups = [...groups].sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  const checkedCount = items.filter((i) => i.checked).length;
  const text = formatShoppingListText(sortedGroups, items, false);
  const canShare = typeof navigator.share === 'function';

  const copy = async () => {
    setMenuOpen(false);
    try {
      await navigator.clipboard.writeText(text);
      toast('Boodschappenlijst gekopieerd');
    } catch {
      toast('Kopiëren mag niet in deze browser. Gebruik Delen.', 'error');
    }
  };

  const share = async () => {
    setMenuOpen(false);
    try {
      await navigator.share({ title: 'Boodschappenlijst', text });
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) toast('De lijst kon niet worden gedeeld.', 'error');
    }
  };

  const add = () => {
    const value = newItem.trim();
    if (!value) return;
    addManualShoppingItem(value)
      .then(() => setNewItem(''))
      .catch((err: unknown) => toast(toUserMessage(err), 'error'));
  };

  return (
    <div>
      <PageHeader
        title="Boodschappenlijst"
        subtitle={items.length ? `Nog ${items.length - checkedCount} te halen · ${checkedCount} klaar` : undefined}
        actions={
          items.length > 0 && (
            <>
              {canShare && (
                <IconButton label="Lijst delen" onClick={() => void share()}>
                  <Share2 className="size-5" />
                </IconButton>
              )}
              <IconButton label="Meer acties" onClick={() => setMenuOpen(true)}>
                <MoreHorizontal className="size-5" />
              </IconButton>
            </>
          )
        }
      />

      <form
        className="mb-6 flex max-w-2xl gap-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input className="field h-12 flex-1 bg-surface shadow-soft" placeholder="Bijv. koffie" aria-label="Nieuwe boodschap" value={newItem} onChange={(e) => setNewItem(e.target.value)} />
        <Button type="submit" variant="primary" size="lg" icon={<Plus className="size-5" />} disabled={!newItem.trim()}>
          Toevoegen
        </Button>
      </form>

      {items.length === 0 ? (
        <EmptyState icon={<ShoppingBasket className="size-7" />} title="Je boodschappenlijst is leeg">
          Voeg hierboven iets toe, kies “Boodschappen” bij een recept of maak een lijst vanuit de weekplanner.
        </EmptyState>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-2 lg:gap-5">
          {sortedGroups.map((g) => {
            const groupItems = items.filter((i) => i.groupId === g.id).sort((a, b) => a.order - b.order);
            if (!groupItems.length) return null;
            return <GroupCard key={g.id} group={g} items={groupItems} />;
          })}
        </div>
      )}

      <Dialog open={menuOpen} onClose={() => setMenuOpen(false)} title="Boodschappenlijst">
        <div className="-mx-2 flex flex-col pb-2">
          <button type="button" className="flex h-12 items-center gap-3 rounded-xl px-3 text-left text-[16px] hover:bg-surface-2" onClick={() => void copy()}>
            <ClipboardCopy className="size-5 text-ink-3" aria-hidden /> Kopiëren als tekst
          </button>
          {canShare && (
            <button type="button" className="flex h-12 items-center gap-3 rounded-xl px-3 text-left text-[16px] hover:bg-surface-2" onClick={() => void share()}>
              <Share2 className="size-5 text-ink-3" aria-hidden /> Delen
            </button>
          )}
          <button
            type="button"
            disabled={checkedCount === 0}
            className="flex h-12 items-center gap-3 rounded-xl px-3 text-left text-[16px] hover:bg-surface-2 disabled:opacity-40"
            onClick={() => {
              setMenuOpen(false);
              clearCheckedShoppingItems()
                .then((n) => toast(`${n} ${n === 1 ? 'boodschap' : 'boodschappen'} opgeruimd`))
                .catch((err: unknown) => toast(toUserMessage(err), 'error'));
            }}
          >
            <Check className="size-5 text-ink-3" aria-hidden /> Afgevinkte boodschappen opruimen
          </button>
          <button
            type="button"
            disabled={checkedCount === 0}
            className="flex h-12 items-center gap-3 rounded-xl px-3 text-left text-[16px] hover:bg-surface-2 disabled:opacity-40"
            onClick={() => {
              setMenuOpen(false);
              uncheckAllShoppingItems().catch((err: unknown) => toast(toUserMessage(err), 'error'));
            }}
          >
            <ListRestart className="size-5 text-ink-3" aria-hidden /> Alle vinkjes weghalen
          </button>
          <button
            type="button"
            className="flex h-12 items-center gap-3 rounded-xl px-3 text-left text-[16px] text-danger hover:bg-danger-soft"
            onClick={async () => {
              setMenuOpen(false);
              const ok = await confirm({ title: 'Boodschappenlijst leegmaken?', message: 'Alles verdwijnt van de lijst. Je recepten blijven bewaard.', confirmLabel: 'Leegmaken', danger: true });
              if (ok) await clearShoppingList().catch((err: unknown) => toast(toUserMessage(err), 'error'));
            }}
          >
            <Trash2 className="size-5" aria-hidden /> Hele lijst leegmaken
          </button>
        </div>
      </Dialog>
    </div>
  );
}
