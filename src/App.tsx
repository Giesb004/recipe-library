import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { BookOpen, CalendarDays, Plus, Settings as SettingsIcon, ShoppingBasket, RefreshCw, DatabaseZap } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { CloudBackup } from './components/CloudBackup';
import { db } from './db/db';
import { cleanupOrphanImages } from './db/repo';
import { FeedbackProvider, useFeedback } from './components/feedback';
import { Button, LoadingState, cx } from './components/ui';
import { Link, useRoute } from './lib/router';
import { toUserMessage } from './lib/errors';
import { useTheme } from './hooks/useTheme';
import { RecipesPage } from './pages/RecipesPage';
import { RecipeDetailPage } from './pages/RecipeDetailPage';
import { RecipeEditorPage } from './pages/RecipeEditorPage';
import { CookingPage } from './pages/CookingPage';
import { PlannerPage } from './pages/PlannerPage';
import { ShoppingPage } from './pages/ShoppingPage';
import { SettingsPage } from './pages/SettingsPage';

// The import page pulls in OCR code; load it only when needed.
const ImportPage = lazy(() => import('./pages/ImportPage'));

const ASSET_LOGO = import.meta.env.BASE_URL + 'cookbook-logo-64.png';

const NAV = [
  { key: 'recipes', to: '/', label: 'Recipes', icon: BookOpen },
  { key: 'planner', to: '/planner', label: 'Planner', icon: CalendarDays },
  { key: 'import', to: '/import', label: 'Import', icon: Plus },
  { key: 'shopping', to: '/shopping', label: 'Shopping', icon: ShoppingBasket },
  { key: 'settings', to: '/settings', label: 'Settings', icon: SettingsIcon },
] as const;

function activeSection(segments: string[]): string {
  const first = segments[0] ?? '';
  if (first === '' || first === 'recipe' || first === 'new') return 'recipes';
  return first;
}

function Navigation({ active, hideOnPhone }: { active: string; hideOnPhone: boolean }) {
  return (
    <>
      <nav
        aria-label="Main"
        className={cx(
          'fixed inset-x-0 bottom-0 z-30 border-t border-line/80 bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden',
          hideOnPhone && 'hidden',
        )}
      >
        <ul className="mx-auto grid max-w-lg grid-cols-5 px-1.5">
          {NAV.map(({ key, to, label, icon: Icon }) => {
            const isActive = active === key;
            const isImport = key === 'import';
            return (
              <li key={key}>
                <Link
                  to={to}
                  aria-current={isActive ? 'page' : undefined}
                  className={cx(
                    'flex h-(--nav-height) flex-col items-center justify-center gap-1 text-[10px] font-bold transition-colors min-[350px]:text-[11px]',
                    isActive ? 'text-accent' : 'text-ink-3 hover:text-ink',
                  )}
                >
                  <span className={cx(
                    'grid place-items-center transition-colors duration-150',
                    isImport ? 'size-11 rounded-[15px] bg-accent text-accent-ink shadow-soft' : 'h-7 w-12 rounded-lg',
                    !isImport && isActive && 'bg-accent-soft',
                  )}>
                    <Icon className={isImport ? 'size-[23px]' : 'size-[21px]'} strokeWidth={isActive || isImport ? 2 : 1.65} aria-hidden />
                  </span>
                  <span className={isImport ? 'sr-only' : undefined}>{label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <aside className="fixed inset-y-0 left-0 z-30 hidden w-(--sidebar-width) flex-col border-r border-line/75 bg-sidebar px-4 py-8 md:flex xl:px-5">
        <Link to="/" className="mx-1.5 flex items-center gap-2.5 rounded-xl" aria-label="Recipe Library home">
          <img src={ASSET_LOGO} alt="" width={36} height={36} className="size-9 shrink-0" />
          <span className="text-[16px] leading-tight font-extrabold tracking-tight xl:text-[17px]">Recipe Library</span>
        </Link>
        <Link
          to="/import"
          aria-current={active === 'import' ? 'page' : undefined}
          className="mt-10 flex min-h-11 items-center gap-2.5 rounded-xl bg-accent px-3.5 text-[14px] font-bold text-accent-ink transition-colors hover:bg-accent-hover"
        >
          <Plus className="size-5" aria-hidden />
          Add recipe
        </Link>
        <nav aria-label="Main" className="mt-7">
          <ul className="space-y-1">
            {NAV.filter(({ key }) => key !== 'import').map(({ key, to, label, icon: Icon }) => {
              const isActive = active === key;
              return (
                <li key={key}>
                  <Link
                    to={to}
                    aria-current={isActive ? 'page' : undefined}
                    className={cx(
                      'flex min-h-11 items-center gap-3 rounded-xl px-3.5 text-[14px] font-bold transition-colors',
                      isActive ? 'bg-accent-soft text-accent' : 'text-ink-2 hover:bg-surface/75 hover:text-ink',
                    )}
                  >
                    <Icon className="size-5" strokeWidth={isActive ? 2 : 1.7} aria-hidden />
                    {label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </aside>
    </>
  );
}

function UpdatePrompt() {
  const { toast } = useFeedback();
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      // Check for updates hourly while the app stays open.
      if (registration) window.setInterval(() => void registration.update().catch(() => undefined), 60 * 60 * 1000);
    },
  });

  useEffect(() => {
    if (offlineReady) {
      toast('The app is ready to work offline.', 'info');
      setOfflineReady(false);
    }
  }, [offlineReady, setOfflineReady, toast]);

  if (!needRefresh) return null;
  return (
    <div className="fixed inset-x-0 top-0 z-50 flex justify-center px-4 pt-[max(env(safe-area-inset-top),0.75rem)] md:left-(--sidebar-width)">
      <div role="status" className="flex max-w-md animate-slide-up items-center gap-3 rounded-2xl bg-surface px-4 py-3 shadow-overlay">
        <RefreshCw className="size-5 shrink-0 text-accent" aria-hidden />
        <p className="flex-1 text-[14px]">A new version is available. Your recipes are kept.</p>
        <Button size="sm" variant="ghost" onClick={() => setNeedRefresh(false)}>
          Later
        </Button>
        <Button size="sm" variant="primary" onClick={() => void updateServiceWorker(true)}>
          Update
        </Button>
      </div>
    </div>
  );
}

function Routes() {
  const route = useRoute();
  const [a, b, c] = route.segments;
  let page: ReactNode;
  let chrome = true;
  const editing = (a === 'recipe' && c === 'edit') || a === 'new' || (a === 'import' && b === 'review');

  if (!a) page = <RecipesPage />;
  else if (a === 'recipe' && b && c === 'edit') page = <RecipeEditorPage key={`edit-${b}`} mode="edit" recipeId={b} />;
  else if (a === 'recipe' && b && c === 'cook') {
    page = <CookingPage key={b} recipeId={b} />;
    chrome = false;
  } else if (a === 'recipe' && b) page = <RecipeDetailPage key={b} recipeId={b} />;
  else if (a === 'new') page = <RecipeEditorPage key="new" mode="new" />;
  else if (a === 'import' && b === 'review') page = <RecipeEditorPage key="import" mode="import" />;
  else if (a === 'import') page = <ImportPage />;
  else if (a === 'planner') page = <PlannerPage />;
  else if (a === 'shopping') page = <ShoppingPage />;
  else if (a === 'settings') page = <SettingsPage />;
  else page = <NotFound />;

  if (!chrome) return <main id="main" tabIndex={-1}>{page}</main>;
  return (
    <>
      <Navigation active={activeSection(route.segments)} hideOnPhone={editing} />
      <main id="main" tabIndex={-1} className="pb-nav md:pl-(--sidebar-width)">
        <div className="app-gutter mx-auto w-full max-w-[86rem]">
          <Suspense fallback={<LoadingState />}>{page}</Suspense>
        </div>
      </main>
    </>
  );
}

function NotFound() {
  return (
    <div className="py-24 text-center">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <p className="mt-2 text-ink-2">This page does not exist.</p>
      <Link to="/" className="mt-6 inline-block font-medium text-accent underline-offset-2 hover:underline">
        Go to your recipes
      </Link>
    </div>
  );
}

export default function App() {
  useTheme();
  const [dbError, setDbError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    db.open()
      .then(() => {
        setReady(true);
        // Housekeeping when the browser is idle.
        const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 2000));
        idle(() => void cleanupOrphanImages().catch(() => undefined));
      })
      .catch((err: unknown) => setDbError(toUserMessage(err, 'Your recipe database could not be opened. Reload the page to try again.')));
  }, []);

  if (dbError) {
    return (
      <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-6 text-center">
        <DatabaseZap className="mb-4 size-10 text-danger" aria-hidden />
        <h1 className="text-2xl font-semibold">Storage unavailable</h1>
        <p className="mt-3 text-ink-2">{dbError}</p>
        <Button className="mt-6" variant="primary" onClick={() => window.location.reload()}>
          Reload
        </Button>
      </div>
    );
  }
  if (!ready) return <LoadingState label="Opening your library…" />;

  return (
    <FeedbackProvider>
      <a href="#main" onClick={(event) => {
        event.preventDefault();
        document.getElementById('main')?.focus();
      }} className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2">
        Skip to content
      </a>
      <CloudBackup />
      <UpdatePrompt />
      <Routes />
    </FeedbackProvider>
  );
}
