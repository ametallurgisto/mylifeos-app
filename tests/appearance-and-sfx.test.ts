import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Script } from "node:vm";
import {
  DEFAULT_SOUND_PROFILE, DEFAULT_THEME, SOUND_OPTIONS, SOUND_STORAGE_KEY, THEME_OPTIONS,
  THEME_STORAGE_KEY, getThemeInitScript, getThemeOption, isSoundProfile, isThemeId,
  readStoredSoundProfile, readStoredTheme, writeStoredSoundProfile, writeStoredTheme,
} from "../src/lib/appearance.ts";
import { playSfx, type SfxName } from "../src/lib/sound-engine.ts";

const soundNames: SfxName[] = [
  "tap", "toggleOn", "toggleOff", "primary", "complete", "uncomplete", "capture",
  "focusStart", "focusComplete", "modalOpen", "modalClose", "attention",
];

test("appearance defaults, storage keys and option metadata match LIFE OS", () => {
  assert.equal(DEFAULT_THEME, "obsidian-glass");
  assert.equal(DEFAULT_SOUND_PROFILE, "glass");
  assert.equal(THEME_STORAGE_KEY, "lifeos.theme");
  assert.equal(SOUND_STORAGE_KEY, "lifeos.sound");
  assert.deepEqual(THEME_OPTIONS.map(({ id, name, colorScheme }) => [id, name, colorScheme]), [
    ["obsidian-glass", "Obsidian Glass", "dark"],
    ["aurora-glass", "Midnight Aurora", "dark"],
    ["frost-paper", "Warm Frost", "light"],
  ]);
  for (const theme of THEME_OPTIONS) {
    assert.equal(isThemeId(theme.id), true);
    assert.equal(getThemeOption(theme.id), theme);
    assert.ok(theme.tagline.trim());
    assert.equal(theme.swatches.length, 3);
    assert.equal(theme.themeColor, theme.swatches[0]);
    for (const color of theme.swatches) assert.match(color, /^#[0-9a-f]{6}$/i);
  }
  assert.deepEqual(SOUND_OPTIONS.map(({ id, label }) => [id, label]), [
    ["glass", "Glass"], ["soft", "Soft"], ["off", "Off"],
  ]);
  for (const sound of SOUND_OPTIONS) {
    assert.equal(isSoundProfile(sound.id), true);
    assert.ok(sound.description.trim());
  }
  for (const invalid of ["", "unknown", "toString", null, undefined, 1, ["glass"], {}]) {
    assert.equal(isThemeId(invalid), false);
    assert.equal(isSoundProfile(invalid), false);
  }
  assert.equal(isThemeId("glass"), false);
  assert.equal(isSoundProfile("aurora-glass"), false);
});

test("storage and all sound effects are safe during server rendering", () => {
  assert.equal(typeof window, "undefined");
  assert.doesNotThrow(() => writeStoredTheme("aurora-glass"));
  assert.doesNotThrow(() => writeStoredSoundProfile("off"));
  assert.equal(readStoredTheme(), DEFAULT_THEME);
  assert.equal(readStoredSoundProfile(), DEFAULT_SOUND_PROFILE);
  for (const name of soundNames) {
    for (const { id } of SOUND_OPTIONS) assert.doesNotThrow(() => playSfx(name, id));
  }
});

test("the pre-paint script validates both preferences independently and survives blocked storage", () => {
  const source = getThemeInitScript();
  assert.ok(source.includes("lifeos.theme"));
  assert.ok(source.includes("lifeos.sound"));
  assert.ok(source.includes("obsidian-glass"));
  const script = new Script(source);
  function initialize(getItem: (key: string) => string | null) {
    const documentElement = { dataset: {}, style: {} };
    script.runInNewContext({ document: { documentElement }, localStorage: { getItem } });
    return documentElement;
  }
  for (const { id: theme, colorScheme } of THEME_OPTIONS) {
    for (const { id: sound } of SOUND_OPTIONS) {
      assert.deepEqual(initialize((key) => key === THEME_STORAGE_KEY ? theme : sound), {
        dataset: { theme, sound }, style: { colorScheme },
      });
    }
  }
  const defaults = { dataset: { theme: "obsidian-glass", sound: "glass" }, style: { colorScheme: "dark" } };
  assert.deepEqual(initialize(() => null), defaults);
  assert.deepEqual(initialize(() => { throw new Error("storage blocked"); }), defaults);
  assert.deepEqual(initialize((key) => key === THEME_STORAGE_KEY ? "unknown" : "off"), {
    dataset: { theme: "obsidian-glass", sound: "off" }, style: { colorScheme: "dark" },
  });
  assert.deepEqual(initialize((key) => key === THEME_STORAGE_KEY ? "frost-paper" : "unknown"), {
    dataset: { theme: "frost-paper", sound: "glass" }, style: { colorScheme: "light" },
  });
});

test("preferences round-trip in a browser and tolerate denied access", (t) => {
  const values = new Map<string, string>();
  const browser = {
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    },
  };
  Object.defineProperty(globalThis, "window", { configurable: true, value: browser });
  t.after(() => { Reflect.deleteProperty(globalThis, "window"); });
  writeStoredTheme("frost-paper");
  writeStoredSoundProfile("soft");
  assert.equal(readStoredTheme(), "frost-paper");
  assert.equal(readStoredSoundProfile(), "soft");
  values.set(THEME_STORAGE_KEY, "invalid");
  values.set(SOUND_STORAGE_KEY, "invalid");
  assert.equal(readStoredTheme(), DEFAULT_THEME);
  assert.equal(readStoredSoundProfile(), DEFAULT_SOUND_PROFILE);
  assert.doesNotThrow(() => playSfx("tap"));
  Object.defineProperty(browser, "localStorage", { get() { throw new Error("blocked"); } });
  Object.defineProperty(browser, "AudioContext", { get() { throw new Error("blocked"); } });
  assert.doesNotThrow(() => writeStoredTheme("aurora-glass"));
  assert.doesNotThrow(() => writeStoredSoundProfile("off"));
  assert.equal(readStoredTheme(), DEFAULT_THEME);
  assert.equal(readStoredSoundProfile(), DEFAULT_SOUND_PROFILE);
  assert.doesNotThrow(() => playSfx("complete"));
});

test("the synthesizer reuses one context, scales soft tones and schedules finite envelopes", (t) => {
  let contexts = 0;
  const peaks: number[] = [];
  const filters: { value: number }[] = [];
  const stops: number[] = [];
  class AudioContextStub {
    state = "running";
    currentTime = 0;
    constructor() { contexts++; }
    createBiquadFilter() {
      const frequency = { value: 0 };
      filters.push(frequency);
      return { frequency, Q: { value: 0 }, connect() {} };
    }
    createOscillator() {
      return {
        frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {}, start() {}, stop(time: number) { stops.push(time); },
      };
    }
    createGain() {
      return {
        gain: {
          setValueAtTime() {},
          linearRampToValueAtTime(peak: number) { peaks.push(peak); },
          exponentialRampToValueAtTime() {},
        },
        connect() {},
      };
    }
  }
  Object.defineProperty(globalThis, "window", { configurable: true, value: { AudioContext: AudioContextStub } });
  t.after(() => { Reflect.deleteProperty(globalThis, "window"); });
  for (const name of soundNames) playSfx(name, "off");
  assert.equal(contexts, 0);
  for (const name of soundNames) {
    const start = peaks.length;
    playSfx(name);
    const glass = peaks.slice(start);
    assert.ok(glass.length > 0, name);
    playSfx(name, "soft");
    assert.deepEqual(peaks.slice(start + glass.length), glass.map((gain) => gain * 0.55));
    assert.ok(filters[filters.length - 1].value < filters[filters.length - 2].value);
  }
  assert.equal(contexts, 1);
  assert.equal(stops.length, peaks.length);
  assert.ok(stops.every((time) => time > 0 && time <= 1.301));
});

test("appearance, motion and icon components expose the integration API", async () => {
  const components = {
    "appearance-provider": ["AppearanceProvider", "useAppearance", "AppearanceControls"],
    icons: ["LifeOsIcon", "BrandMark"],
    "motion-primitives": [
      "AmbientBackdrop", "GlassSpotlightCard", "CapacityRingSvg", "FocusHaloSvg",
      "AnimatedCheckmark", "CelebrationBurst", "ViewTransition",
    ],
  };
  for (const [file, exports] of Object.entries(components)) {
    const source = await readFile(new URL(`../src/components/${file}.tsx`, import.meta.url), "utf8");
    for (const name of exports) assert.match(source, new RegExp(`export function ${name}\\b`));
    if (file === "icons") assert.match(source, /export type LifeOsIconName\b/);
    else assert.match(source, /^"use client";/);
  }
});
