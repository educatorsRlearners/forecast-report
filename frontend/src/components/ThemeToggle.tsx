import { useState } from "react";
import { Moon, Sun } from "lucide-react";
import { applyTheme, initialTheme } from "../theme";
import type { Theme } from "../theme";

/** Switches between the light and dark theme. The button names the theme it switches to. */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(() => (document.documentElement.dataset.theme === "dark" ? "dark" : initialTheme()));
  const next: Theme = theme === "dark" ? "light" : "dark";
  const choose = () => {
    applyTheme(next);
    setTheme(next);
  };
  return (
    <button type="button" className="btn btn-secondary" onClick={choose}>
      {next === "dark" ? <Moon size={16} aria-hidden={true} /> : <Sun size={16} aria-hidden={true} />}
      {next === "dark" ? "Dark mode" : "Light mode"}
    </button>
  );
}
