import type { ReactNode } from "react";

export type LifeOsIconName =
  | "today" | "inbox" | "gtd" | "prioritize" | "focus" | "timeBlocks" | "week"
  | "review" | "outcomes" | "routines" | "learning" | "journal" | "money"
  | "health" | "lifestyle" | "hubs" | "preferences" | "search" | "attention"
  | "plus" | "energy" | "check" | "sparkle" | "arrowRight" | "soundOn"
  | "soundOff" | "palette" | "moon" | "sun" | "clock" | "refresh" | "pause"
  | "play" | "close";

const icons: Record<LifeOsIconName, ReactNode> = {
  today: <path d="M2 16h20M6.5 20h11M6 16a6 6 0 0 1 12 0M12 3v3M3.7 7l2 2m12.6 0 2-2" />,
  inbox: <path d="M2.5 13 5.3 5.8A2 2 0 0 1 7.2 4.5h9.6a2 2 0 0 1 1.9 1.3l2.8 7.2v4.5a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2zM3 13h5l1.5 2.5h5L16 13h5" />,
  gtd: <path d="m3 6 1.7 1.7L8 4.4M11 6h10M3 12l1.7 1.7L8 10.4M11 12h10M3 18l1.7 1.7L8 16.4M11 18h7" />,
  prioritize: <path d="M3 19h4M3 13h7M3 7h9m1.5 2L17 5l3.5 4M17 5v14" />,
  focus: (
    <>
      <path d="M3 9V6a3 3 0 0 1 3-3h3m6 0h3a3 3 0 0 1 3 3v3m0 6v3a3 3 0 0 1-3 3h-3m-6 0H6a3 3 0 0 1-3-3v-3" />
      <circle cx="12" cy="12" r="4.25" />
    </>
  ),
  timeBlocks: (
    <>
      <rect x="3" y="3.5" width="18" height="17" rx="3" />
      <path d="M3 10h18M10 10v10M10 15h11" />
    </>
  ),
  week: (
    <>
      <rect x="3" y="4.5" width="18" height="16" rx="3" />
      <path d="M7.5 2.5v4m9-4v4M3 9.5h18M7.5 13.5v3m4.5-3v3m4.5-3v3" />
    </>
  ),
  review: <path d="M4.5 7.5A9 9 0 1 1 3 13M4 3v5h5m-.5 4.5 2.4 2.4 4.9-5" />,
  outcomes: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1" />
    </>
  ),
  routines: <path d="M3 10V9a3 3 0 0 1 3-3h14l-3-3m3 3-3 3m4 5v1a3 3 0 0 1-3 3H4l3-3m-3 3 3 3" />,
  learning: <path d="m2 9 10-5 10 5-10 5zM6 11v5c3 3 9 3 12 0v-5m4-2v6" />,
  journal: (
    <>
      <rect x="4" y="3" width="16" height="18" rx="3" />
      <path d="M8 3v18m3.5-13h5m-5 4h3" />
    </>
  ),
  money: <path d="M19 8V6a2 2 0 0 0-2.5-2L5 6.5a2.5 2.5 0 0 0-2 2.4V17a3 3 0 0 0 3 3h13a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2H4m17 4h-4a2 2 0 0 0 0 4h4" />,
  health: <path d="M12 21C9 18.5 2.5 14 2.5 9a5.1 5.1 0 0 1 9.5-2.6A5.1 5.1 0 0 1 21.5 9c0 5-6.5 9.5-9.5 12ZM6 12h3l1.5-3 2.5 6 1.5-3H18" />,
  lifestyle: <path d="M5.5 18.5C1 9 9 4.5 20.5 3.5c0 12-4 19-15 15ZM3 21l12-12" />,
  hubs: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="2" />
      <rect x="14" y="3" width="7" height="7" rx="2" />
      <rect x="3" y="14" width="7" height="7" rx="2" />
      <rect x="14" y="14" width="7" height="7" rx="2" />
    </>
  ),
  preferences: (
    <>
      <path d="M3 7h3m5 0h10M3 17h10m5 0h3" />
      <circle cx="8.5" cy="7" r="2.5" />
      <circle cx="15.5" cy="17" r="2.5" />
    </>
  ),
  search: <><circle cx="10.5" cy="10.5" r="7.25" /><path d="m16 16 5 5" /></>,
  attention: <path d="M5.5 10a6.5 6.5 0 1 1 13 0c0 4 2 4.5 2 6.5h-17c0-2 2-2.5 2-6.5ZM10 20a2.5 2.5 0 0 0 4 0" />,
  plus: <path d="M12 4v16M4 12h16" />,
  energy: <path d="m13.5 2-10 12H11L10 22l10.5-12H13z" />,
  check: <path d="m4.5 12.5 5 5 10-11" />,
  sparkle: <path d="M10 5c.8 6 2 7.2 8 8-6 .8-7.2 2-8 8-.8-6-2-7.2-8-8 6-.8 7.2-2 8-8Zm8-3v6m-3-3h6" />,
  arrowRight: <path d="M4 12h16m-7-7 7 7-7 7" />,
  soundOn: <path d="M3 9h4l5-4v14l-5-4H3zM16 9a5 5 0 0 1 0 6m3-9a9 9 0 0 1 0 12" />,
  soundOff: <path d="M3 9h4l5-4v14l-5-4H3zM16 9.5l5 5m0-5-5 5" />,
  palette: (
    <>
      <path d="M12 3a9 9 0 0 0 0 18c2.5 0 3.1-1.6 2-3.3-1.2-1.9-.2-3.7 2-3.7h2a3.5 3.5 0 0 0 3.5-3.5C21.5 6.5 17 3 12 3Z" />
      <path d="M7 12h.1M10 8h.1m5 0h.1" strokeWidth="2.75" />
    </>
  ),
  moon: <path d="M20.8 14A9 9 0 0 1 10 3.2 9 9 0 1 0 20.8 14Z" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4.25" />
      <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
    </>
  ),
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 6.5V12l4 2.5" /></>,
  refresh: <path d="M20 4v5h-5M4 20v-5h5M4.5 9a8 8 0 0 1 15-1M19.5 15a8 8 0 0 1-15 1" />,
  pause: <path d="M8.5 5v14m7-14v14" />,
  play: <path d="M6.5 4.7a.8.8 0 0 1 1.2-.7l12 7.3a.8.8 0 0 1 0 1.4L7.7 20a.8.8 0 0 1-1.2-.7z" />,
  close: <path d="m5.5 5.5 13 13m0-13-13 13" />,
};

type MarkProps = { size?: number; className?: string };

export function LifeOsIcon({ name, size = 18, className, title }: MarkProps & {
  name: LifeOsIconName;
  title?: string;
}) {
  return (
    <svg
      className={className ? `lifeos-icon ${className}` : "lifeos-icon"}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : "true"}
      aria-label={title}
    >
      {title && <title>{title}</title>}
      {icons[name]}
    </svg>
  );
}

export function BrandMark({ size = 40, className }: MarkProps) {
  return (
    <span
      className={className ? `brand-mark ${className}` : "brand-mark"}
      aria-hidden="true"
      data-size={size}
      style={{ width: size, height: size, fontSize: size * 0.55 }}
    >
      L
    </span>
  );
}
