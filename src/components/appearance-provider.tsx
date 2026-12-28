"use client";

import {
  createContext, useContext, useEffect, useId, useMemo, useRef, useState,
  useSyncExternalStore, type ReactNode,
} from "react";
import {
  DEFAULT_SOUND_PROFILE, DEFAULT_THEME, SOUND_OPTIONS, THEME_OPTIONS, getThemeOption,
  readStoredSoundProfile, readStoredTheme, writeStoredSoundProfile, writeStoredTheme,
  type SoundProfile, type ThemeId,
} from "@/lib/appearance";
import { playSfx, type SfxName } from "@/lib/sound-engine";
import { LifeOsIcon } from "./icons";

type ActiveSound = Exclude<SoundProfile, "off">;
type Appearance = {
  theme: ThemeId;
  setTheme: (theme: ThemeId) => void;
  soundProfile: SoundProfile;
  setSoundProfile: (profile: SoundProfile) => void;
  lastActiveSound: ActiveSound;
  toggleSoundMute: () => void;
  play: (name: SfxName) => void;
};

const AppearanceContext = createContext<Appearance>({
  theme: DEFAULT_THEME,
  soundProfile: DEFAULT_SOUND_PROFILE,
  lastActiveSound: "glass",
  setTheme: () => {},
  setSoundProfile: () => {},
  toggleSoundMute: () => {},
  play: () => {},
});

export function useAppearance() {
  return useContext(AppearanceContext);
}

// Keep the server snapshot through hydration without overwriting the pre-paint script.
const subscribe = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const hydrated = useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot);
  const [storedTheme, updateTheme] = useState(readStoredTheme);
  const [storedSound, updateSound] = useState(readStoredSoundProfile);
  const [previousSound, updatePreviousSound] = useState<ActiveSound>(
    storedSound === "off" ? "glass" : storedSound,
  );
  const theme = hydrated ? storedTheme : DEFAULT_THEME;
  const soundProfile = hydrated ? storedSound : DEFAULT_SOUND_PROFILE;
  const lastActiveSound = hydrated ? previousSound : "glass";

  useEffect(() => {
    if (!hydrated) return;
    const root = document.documentElement;
    const option = getThemeOption(theme);
    root.dataset.theme = theme;
    root.dataset.sound = soundProfile;
    root.style.colorScheme = option.colorScheme;
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "theme-color";
      document.head.append(meta);
    }
    meta.content = option.themeColor;
  }, [hydrated, theme, soundProfile]);

  const value = useMemo<Appearance>(() => {
    function setTheme(next: ThemeId) {
      updateTheme(next);
      writeStoredTheme(next);
    }

    function setSoundProfile(next: SoundProfile) {
      if (next !== "off") updatePreviousSound(next);
      updateSound(next);
      writeStoredSoundProfile(next);
    }

    function toggleSoundMute() {
      if (soundProfile === "off") {
        setSoundProfile(lastActiveSound);
        playSfx("toggleOn", lastActiveSound);
      } else {
        setSoundProfile("off");
      }
    }

    return {
      theme, setTheme, soundProfile, setSoundProfile, lastActiveSound, toggleSoundMute,
      play: (name) => playSfx(name, soundProfile),
    };
  }, [theme, soundProfile, lastActiveSound]);

  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
}

export function AppearanceControls({ compact = false }: { compact?: boolean }) {
  const { theme, setTheme, soundProfile, setSoundProfile, toggleSoundMute, play } = useAppearance();
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const popoverId = useId();
  const muted = soundProfile === "off";
  const muteLabel = muted ? "Unmute sound" : "Mute sound";

  useEffect(() => {
    if (!open) return;
    function closeOutside(event: Event) {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  return (
    <div ref={container} className={compact ? "appearance-controls compact" : "appearance-controls"}>
      <button
        type="button"
        className={muted ? "sound-toggle-btn muted" : "sound-toggle-btn"}
        aria-label={muteLabel}
        title={muteLabel}
        onClick={toggleSoundMute}
      >
        <LifeOsIcon name={muted ? "soundOff" : "soundOn"} size={compact ? 16 : 18} />
      </button>
      <button
        type="button"
        ref={trigger}
        className="appearance-trigger"
        title="Appearance and sound"
        aria-label="Appearance and sound"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? popoverId : undefined}
        onClick={() => {
          play(open ? "modalClose" : "modalOpen");
          setOpen(!open);
        }}
      >
        <LifeOsIcon name="palette" size={compact ? 16 : 18} />
      </button>
      {open && (
        <div id={popoverId} className="theme-popover" role="dialog" aria-label="Appearance and sound">
          <section className="theme-popover-section">
            <h3>Theme</h3>
            {THEME_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                className={theme === option.id ? "theme-option selected" : "theme-option"}
                aria-pressed={theme === option.id}
                onClick={() => {
                  setTheme(option.id);
                  play("toggleOn");
                }}
              >
                <span className="theme-swatch-stack" aria-hidden="true">
                  {option.swatches.map((color) => (
                    <span key={color} className="theme-swatch" style={{ backgroundColor: color }} />
                  ))}
                </span>
                <span><strong>{option.name}</strong><small>{option.tagline}</small></span>
              </button>
            ))}
          </section>
          <section className="theme-popover-section">
            <h3>Sound feedback</h3>
            <div className="sound-option-row">
              {SOUND_OPTIONS.map(({ id, label, description }) => (
                <button
                  key={id}
                  type="button"
                  className={soundProfile === id ? "sound-chip selected" : "sound-chip"}
                  aria-pressed={soundProfile === id}
                  title={description}
                  onClick={() => {
                    setSoundProfile(id);
                    if (id !== "off") playSfx("toggleOn", id);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="sound-test-btn"
              onClick={() => playSfx("complete", soundProfile === "off" ? "glass" : soundProfile)}
            >
              Preview chime
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
