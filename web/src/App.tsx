import { LogOut, Moon, Sun } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation } from "react-router";
import { Button, Dot, Spinner, Wordmark, cx } from "./components/ui";
import { api, type AuthState, type BridgeStatus } from "./lib/api";
import { useTheme } from "./lib/theme";
import { Cameras } from "./routes/Cameras";
import { SignIn, Setup } from "./routes/Gate";
import { Live } from "./routes/Live";
import { Settings } from "./routes/Settings";

/** Whether the bridge container is awake: it's what costs money, so show it. */
function BridgeIndicator() {
  const [status, setStatus] = useState<BridgeStatus | null>(null);
  const { pathname } = useLocation();
  useEffect(() => {
    let alive = true;
    const load = () => api<BridgeStatus>("/api/status").then((s) => alive && setStatus(s), () => undefined);
    void load();
    const t = setInterval(load, 15_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [pathname]);
  if (!status) return null;
  return (
    <Link
      to="/settings"
      title={status.bridgeRunning ? "The bridge is awake. It sleeps a few minutes after the last viewer leaves." : "The bridge is asleep and costs nothing."}
      className="hidden h-7 items-center gap-2 rounded-full border border-border px-2.5 text-[12px] text-fg-muted transition-colors hover:border-border-strong hover:text-fg sm:inline-flex"
    >
      <Dot tone={status.bridgeRunning ? "success" : "neutral"} pulse={status.bridgeRunning} />
      Bridge {status.bridgeRunning ? "awake" : "asleep"}
    </Link>
  );
}

function Shell({ onSignOut }: { onSignOut: () => void }) {
  const [theme, setTheme] = useTheme();
  const { pathname } = useLocation();
  const signOut = async () => {
    await api("/auth/logout", { json: {} }).catch(() => undefined);
    onSignOut();
  };
  const tab = (active: boolean) =>
    cx("inline-flex h-8 items-center rounded-md px-3 text-[13px] font-medium transition-colors", active ? "bg-surface-2 text-fg" : "text-fg-muted hover:text-fg");
  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-30 border-b border-border bg-glass backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-[1240px] items-center gap-5 px-4 sm:px-6">
          <Link to="/" aria-label="clink home" className="shrink-0">
            <Wordmark />
          </Link>
          <nav className="flex items-center gap-0.5">
            <NavLink to="/" end className={({ isActive }) => tab(isActive || pathname.startsWith("/live"))}>
              Cameras
            </NavLink>
            <NavLink to="/settings" className={({ isActive }) => tab(isActive)}>
              Settings
            </NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-1.5">
            <BridgeIndicator />
            <Button
              variant="ghost"
              size="icon"
              aria-label={theme === "dark" ? "Light theme" : "Dark theme"}
              title={theme === "dark" ? "Light theme" : "Dark theme"}
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            >
              {theme === "dark" ? <Sun /> : <Moon />}
            </Button>
            <Button variant="ghost" size="icon" aria-label="Sign out" title="Sign out" onClick={signOut}>
              <LogOut />
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[1240px] px-4 py-7 sm:px-6 sm:py-9">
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
