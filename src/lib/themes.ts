export type ThemeId =
  | "financial"
  | "midnight-slate"
  | "nordic"
  | "emerald-terminal"
  | "warm-paper";

export type ThemeMode = "light" | "dark";

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  description: string;
  swatches: {
    light: [string, string, string];
    dark: [string, string, string];
  };
}

export const THEMES: ThemeMeta[] = [
  {
    id: "financial",
    name: "Financial",
    description: "Crisp emerald gains, rose outflows, neutral slate surfaces.",
    swatches: {
      light: ["#f8fafc", "#059669", "#e11d48"],
      dark: ["#0b1120", "#34d399", "#fb7185"],
    },
  },
  {
    id: "midnight-slate",
    name: "Midnight Slate",
    description: "Cool slate & crisp teal fintech look.",
    swatches: {
      light: ["#f1f5f9", "#0d9488", "#e11d48"],
      dark: ["#090e1a", "#2dd4bf", "#f43f5e"],
    },
  },
  {
    id: "nordic",
    name: "Nordic",
    description: "Calm arctic blue-gray with frost & amber accents.",
    swatches: {
      light: ["#f4f7fa", "#2563eb", "#d97706"],
      dark: ["#0f1722", "#60a5fa", "#fbbf24"],
    },
  },
  {
    id: "emerald-terminal",
    name: "Emerald Terminal",
    description: "High-contrast deep forest & phosphor-mint precision.",
    swatches: {
      light: ["#f2f7f4", "#047857", "#be123c"],
      dark: ["#07120e", "#34f5b5", "#ff6b81"],
    },
  },
  {
    id: "warm-paper",
    name: "Warm Paper",
    description: "Editorial warm ivory/espresso with terracotta & sage.",
    swatches: {
      light: ["#faf6f0", "#3d7a5a", "#c2593f"],
      dark: ["#171310", "#6fb38f", "#e07a5f"],
    },
  },
];

export const VALID_THEME_IDS = new Set<string>(THEMES.map((t) => t.id));
export const VALID_THEME_MODES = new Set<string>(["light", "dark"]);

export function sanitizeTheme(raw?: string | null): ThemeId {
  if (raw && VALID_THEME_IDS.has(raw)) return raw as ThemeId;
  return "financial";
}

export function sanitizeThemeMode(raw?: string | null): ThemeMode {
  if (raw && VALID_THEME_MODES.has(raw)) return raw as ThemeMode;
  return "dark";
}
