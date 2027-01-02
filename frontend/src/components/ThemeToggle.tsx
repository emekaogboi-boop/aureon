"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

export const THEME_KEY = "aureon-theme";
export default function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    function sync() {
      const preference = document.documentElement.dataset.theme;
      setDark(preference === "dark" || (!preference && media.matches));
    }
    function storage(event: StorageEvent) {
      if (event.key !== THEME_KEY) return;
      if (event.newValue === "dark" || event.newValue === "light") document.documentElement.dataset.theme = event.newValue;
      else delete document.documentElement.dataset.theme;
      sync();
    }
    sync();
    media.addEventListener("change", sync);
    window.addEventListener("storage", storage);
    return () => { media.removeEventListener("change", sync); window.removeEventListener("storage", storage); };
  }, []);
  function toggle() {
    const theme = dark ? "light" : "dark";
    document.documentElement.dataset.theme = theme;
    try { window.localStorage.setItem(THEME_KEY, theme); } catch { /* theme works for this session */ }
    setDark(!dark);
  }
  return <button type="button" onClick={toggle} className="au-btn au-icon-btn" aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} title={dark ? "Light mode" : "Dark mode"}>
    {dark ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
    <span className="au-action-label">{dark ? "Light mode" : "Dark mode"}</span>
  </button>;
}

