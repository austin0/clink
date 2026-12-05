import { useEffect, useState } from "react";

/** The dark/light theme, saved per device and shared by every component using it. */
export function useTheme() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme ?? "dark");
  const set = (next: "dark" | "light") => {
    document.documentElement.dataset.theme = next;
    localStorage.setItem("clink.theme", next);
    setTheme(next);
    window.dispatchEvent(new Event("clink:theme"));
  };
  useEffect(() => {
    const sync = () => setTheme(document.documentElement.dataset.theme ?? "dark");
    window.addEventListener("clink:theme", sync);
    return () => window.removeEventListener("clink:theme", sync);
  }, []);
  return [theme as "dark" | "light", set] as const;
}
