import { LogOut, Moon, Settings as SettingsIcon, Sun } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { BrowserRouter, Link, NavLink, Route, Routes } from "react-router";
import { Button, Spinner, Wordmark, cx } from "./components/ui";
import { api, type AuthState } from "./lib/api";
import { Cameras } from "./routes/Cameras";
import { SignIn, Setup } from "./routes/Gate";
import { Live } from "./routes/Live";
import { Settings } from "./routes/Settings";

function ThemeToggle() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme ?? "dark");
  const flip = () => {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("clink.theme", next);
    setTheme(next);
  };
  return (
    <Button variant="ghost" size="icon" aria-label="Toggle theme" onClick={flip}>
      {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </Button>
  );
}

function Shell({ onSignOut }: { onSignOut: () => void }) {
  const signOut = async () => {
    await api("/auth/logout", { json: {} }).catch(() => undefined);
    onSignOut();
  };
  const tab = ({ isActive }: { isActive: boolean }) =>
    cx("rounded-lg px-3 py-1.5 text-sm transition-colors", isActive ? "bg-surface-2 text-fg" : "text-fg-muted hover:text-fg");
  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-20 border-b border-border bg-glass backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4 sm:px-6">
          <Link to="/" aria-label="clink home">
            <Wordmark />
          </Link>
          <nav className="flex gap-1">
            <NavLink to="/" end className={tab}>
              Cameras
            </NavLink>
            <NavLink to="/settings" className={tab}>
              <span className="inline-flex items-center gap-1.5">
                <SettingsIcon className="size-3.5" /> Settings
              </span>
            </NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <ThemeToggle />
            <Button variant="ghost" size="icon" aria-label="Sign out" onClick={signOut}>
              <LogOut className="size-4" />
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        <Routes>
          <Route path="/" element={<Cameras />} />
          <Route path="/live/:id" element={<Live />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Cameras />} />
        </Routes>
      </main>
    </div>
  );
}

export function App() {
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(() => {
    api<AuthState>("/auth/state").then(setAuth, (e) => setError((e as Error).message));
  }, []);
  useEffect(() => {
    refresh();
    const onSignedOut = () => refresh();
    window.addEventListener("clink:signed-out", onSignedOut);
    return () => window.removeEventListener("clink:signed-out", onSignedOut);
  }, [refresh]);

  if (error) return <div className="p-8 text-sm text-danger">{error}</div>;
  if (!auth)
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner />
      </div>
    );
  if (!auth.signedIn) {
    return auth.hasPasskeys ? <SignIn onDone={refresh} /> : <Setup state={auth} onDone={refresh} />;
  }
  return (
    <BrowserRouter>
      <Shell onSignOut={refresh} />
    </BrowserRouter>
  );
}
