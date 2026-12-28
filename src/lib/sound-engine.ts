import { DEFAULT_SOUND_PROFILE, type SoundProfile } from "./appearance.ts";

export type SfxName =
  | "tap" | "toggleOn" | "toggleOff" | "primary" | "complete" | "uncomplete"
  | "capture" | "focusStart" | "focusComplete" | "modalOpen" | "modalClose" | "attention";

type Tone = {
  hz: number;
  to?: number;
  gain: number;
  duration: number;
  delay?: number;
  attack?: number;
  wave?: "sine" | "triangle";
};

// All times are milliseconds. Layer short transients over quieter, longer resonances.
const effects: Record<SfxName, readonly Tone[]> = {
  tap: [
    { hz: 1480, to: 960, gain: 0.052, duration: 28, wave: "triangle" },
    { hz: 590, to: 390, gain: 0.034, duration: 20 },
  ],
  toggleOn: [
    { hz: 650, to: 1130, gain: 0.065, duration: 42 },
    { hz: 1620, gain: 0.022, duration: 26, delay: 12 },
  ],
  toggleOff: [
    { hz: 970, to: 510, gain: 0.06, duration: 40 },
    { hz: 740, gain: 0.022, duration: 24, delay: 12 },
  ],
  primary: [
    { hz: 265, to: 116, gain: 0.098, duration: 70, attack: 3 },
    { hz: 1318, to: 1100, gain: 0.032, duration: 52, delay: 4, wave: "triangle" },
  ],
  complete: [
    { hz: 523.25, gain: 0.064, duration: 270, attack: 5 },
    { hz: 659.25, gain: 0.054, duration: 270, delay: 56, attack: 5 },
    { hz: 783.99, gain: 0.05, duration: 248, delay: 112, attack: 5 },
  ],
  uncomplete: [{ hz: 510, to: 245, gain: 0.047, duration: 90, attack: 3 }],
  capture: [
    { hz: 410, to: 1320, gain: 0.034, duration: 135, attack: 24, wave: "triangle" },
    { hz: 1568, gain: 0.029, duration: 125, delay: 55, attack: 4 },
  ],
  focusStart: [
    { hz: 293.66, gain: 0.068, duration: 850, attack: 18 },
    { hz: 440, gain: 0.03, duration: 755, attack: 26 },
    { hz: 1468.3, gain: 0.009, duration: 510, attack: 10 },
  ],
  focusComplete: [
    { hz: 392, gain: 0.04, duration: 940, attack: 20 },
    { hz: 493.88, gain: 0.032, duration: 810, delay: 85, attack: 22 },
    { hz: 523.25, gain: 0.045, duration: 1040, delay: 260, attack: 24 },
    { hz: 261.63, gain: 0.05, duration: 1040, delay: 260, attack: 25 },
    { hz: 783.99, gain: 0.02, duration: 880, delay: 290, attack: 22 },
  ],
  modalOpen: [{ hz: 375, to: 860, gain: 0.038, duration: 48, attack: 6 }],
  modalClose: [{ hz: 720, to: 320, gain: 0.035, duration: 42, attack: 5 }],
  attention: [
    { hz: 587.33, gain: 0.05, duration: 125, attack: 5 },
    { hz: 739.99, gain: 0.046, duration: 150, delay: 110, attack: 5 },
  ],
};

let context: AudioContext | undefined;

function synthesize(audio: AudioContext, name: SfxName, profile: SoundProfile) {
  const now = audio.currentTime;
  const filter = audio.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = profile === "soft" ? 1100 : 3300;
  filter.Q.value = -3;
  filter.connect(audio.destination);

  for (const tone of effects[name]) {
    const start = now + (tone.delay ?? 0) / 1000;
    const end = start + tone.duration / 1000;
    const peak = tone.gain * (profile === "soft" ? 0.55 : 1);
    const oscillator = audio.createOscillator();
    oscillator.type = tone.wave ?? "sine";
    oscillator.frequency.setValueAtTime(tone.hz, start);
    if (tone.to) oscillator.frequency.exponentialRampToValueAtTime(tone.to, end);

    const envelope = audio.createGain();
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(peak, start + (tone.attack ?? 1.5) / 1000);
    envelope.gain.exponentialRampToValueAtTime(peak * 0.001, end);
    oscillator.connect(envelope);
    envelope.connect(filter);
    oscillator.start(start);
    oscillator.stop(end);
  }
}

export function playSfx(name: SfxName, profile: SoundProfile = DEFAULT_SOUND_PROFILE): void {
  if (profile === "off" || typeof window === "undefined") return;
  try {
    if (!window.AudioContext) return;
    if (!context || context.state === "closed") context = new window.AudioContext();
    const audio = context;
    if (audio.state === "running") {
      synthesize(audio, name, profile);
    } else {
      void audio.resume().then(() => synthesize(audio, name, profile)).catch(() => {
        // Autoplay policy may reject resume until the next user gesture.
      });
    }
  } catch {
    // A blocked or unavailable audio device must never interrupt an action.
  }
}
