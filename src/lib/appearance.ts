export type ThemeId = "obsidian-glass" | "aurora-glass" | "frost-paper";
export type SoundProfile = "glass" | "soft" | "off";

export const DEFAULT_THEME: ThemeId = "obsidian-glass";
export const DEFAULT_SOUND_PROFILE: SoundProfile = "glass";
export const THEME_STORAGE_KEY = "lifeos.theme";
export const SOUND_STORAGE_KEY = "lifeos.sound";

export const THEME_OPTIONS = [
  {
    id: "obsidian-glass",
    name: "Obsidian Glass",
    tagline: "Deep nocturnal liquid glass",
    colorScheme: "dark",
    themeColor: "#070b14",
    swatches: ["#070b14", "#7c8cff", "#5eead4"],
  },
  {
    id: "aurora-glass",
    name: "Midnight Aurora",
    tagline: "Deep nocturnal emerald glass",
    colorScheme: "dark",
    themeColor: "#050d10",
    swatches: ["#050d10", "#38bdf8", "#34d399"],
  },
  {
    id: "frost-paper",
    name: "Warm Frost",
    tagline: "Refined frosted light paper",
    colorScheme: "light",
    themeColor: "#f3efe6",
    swatches: ["#f3efe6", "#4e5cb8", "#2d7b72"],
  },
] as const satisfies readonly {
  id: ThemeId;
  name: string;
  tagline: string;
  colorScheme: "dark" | "light";
  themeColor: string;
  swatches: readonly [string, string, string];
}[];

export const SOUND_OPTIONS = [
  { id: "glass", label: "Glass", description: "Crisp tactile clicks & soft chimes" },
  { id: "soft", label: "Soft", description: "Whisper-quiet muted feedback" },
  { id: "off", label: "Off", description: "Silent interface" },
] as const satisfies readonly { id: SoundProfile; label: string; description: string }[];

export function isThemeId(value: unknown): value is ThemeId {
  return THEME_OPTIONS.some(({ id }) => id === value);
}

export function isSoundProfile(value: unknown): value is SoundProfile {
  return SOUND_OPTIONS.some(({ id }) => id === value);
}

export function getThemeOption(id: ThemeId) {
  return THEME_OPTIONS.find((option) => option.id === id) ?? THEME_OPTIONS[0];
}

function readPreference(key: string) {
  try {
    return typeof window === "undefined" ? null : window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writePreference(key: string, value: string) {
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(key, value);
  } catch {
    // Preferences still work for this session when storage is blocked.
  }
}

export function readStoredTheme(): ThemeId {
  const value = readPreference(THEME_STORAGE_KEY);
  return isThemeId(value) ? value : DEFAULT_THEME;
}

export function writeStoredTheme(theme: ThemeId): void {
  writePreference(THEME_STORAGE_KEY, theme);
}

export function readStoredSoundProfile(): SoundProfile {
  const value = readPreference(SOUND_STORAGE_KEY);
  return isSoundProfile(value) ? value : DEFAULT_SOUND_PROFILE;
}

export function writeStoredSoundProfile(profile: SoundProfile): void {
  writePreference(SOUND_STORAGE_KEY, profile);
}

export function getThemeInitScript(): string {
  const themes = JSON.stringify(THEME_OPTIONS.map(({ id }) => id));
  const sounds = JSON.stringify(SOUND_OPTIONS.map(({ id }) => id));
  return [
    "(function(){var root=document.documentElement;",
    "function read(key,ids,fallback){",
    "try{var value=localStorage.getItem(key);if(ids.includes(value))return value}catch{}",
    "return fallback}",
    `root.dataset.theme=read("${THEME_STORAGE_KEY}",${themes},"${DEFAULT_THEME}");`,
    `root.dataset.sound=read("${SOUND_STORAGE_KEY}",${sounds},"${DEFAULT_SOUND_PROFILE}");`,
    'root.style.colorScheme=root.dataset.theme==="frost-paper"?"light":"dark"})();',
  ].join("");
}
