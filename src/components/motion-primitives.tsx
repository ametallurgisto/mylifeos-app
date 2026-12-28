"use client";

import {
  useEffect, useId, useRef, type CSSProperties, type HTMLAttributes, type Key,
  type PointerEvent, type ReactNode,
} from "react";
import type { FocusSessionStatus } from "@/domain/focus-session";

export function AmbientBackdrop({ focusActive = false }: { focusActive?: boolean }) {
  return (
    <div className={focusActive ? "ambient-backdrop focus-active" : "ambient-backdrop"} aria-hidden="true">
      <span className="ambient-orb ambient-orb-1" />
      <span className="ambient-orb ambient-orb-2" />
      <span className="ambient-orb ambient-orb-3" />
    </div>
  );
}

type GlassSpotlightCardProps = HTMLAttributes<HTMLElement> & {
  as?: "div" | "aside" | "section" | "article";
};

export function GlassSpotlightCard({
  as: Element = "div", className = "", children, onPointerMove, ...rest
}: GlassSpotlightCardProps) {
  const frame = useRef<number | null>(null);
  const point = useRef({ x: 0, y: 0 });

  useEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
  }, []);

  function trackPointer(event: PointerEvent<HTMLElement>) {
    onPointerMove?.(event);
    if (event.defaultPrevented) return;
    const element = event.currentTarget;
    point.current = { x: event.clientX, y: event.clientY };
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      if (element.closest(".reduce-motion") || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const { left, top, width, height } = element.getBoundingClientRect();
      if (!width || !height) return;
      element.style.setProperty("--spot-x", `${clampPercent(((point.current.x - left) / width) * 100)}%`);
      element.style.setProperty("--spot-y", `${clampPercent(((point.current.y - top) / height) * 100)}%`);
    });
  }

  return (
    <Element {...rest} className={`glass-surface glass-spotlight ${className}`.trim()} onPointerMove={trackPointer}>
      {children}
    </Element>
  );
}

function clampPercent(percent: number) {
  return Number.isFinite(percent) ? Math.max(0, Math.min(percent, 100)) : 0;
}

export function CapacityRingSvg({ percent, size = 116 }: { percent: number; size?: number }) {
  const progress = clampPercent(percent);
  const gradient = useId();
  return (
    <div className="capacity-ring-frame" style={{ width: size, height: size }}>
      <svg
        className="capacity-ring-svg"
        viewBox="0 0 116 116"
        width={size}
        height={size}
        style={{ width: size, height: size }}
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradient} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop stopColor="var(--brand, #7c8cff)" />
            <stop offset="1" stopColor="var(--teal, #5eead4)" />
          </linearGradient>
        </defs>
        <circle className="capacity-ring-track" cx="58" cy="58" r="52" />
        <circle
          className="capacity-ring-fill"
          cx="58" cy="58" r="52"
          pathLength="100"
          style={{ stroke: `url(#${gradient})` }}
          strokeDasharray="100"
          strokeDashoffset={100 - progress}
          visibility={progress === 0 ? "hidden" : undefined}
        />
      </svg>
      <span className="capacity-ring-label"><strong>{Math.round(progress)}%</strong><small>planned</small></span>
    </div>
  );
}

type FocusHaloProps = {
  percent: number;
  minutes: string | number;
  seconds: string | number;
  status: FocusSessionStatus;
};

export function FocusHaloSvg({ percent, minutes, seconds, status }: FocusHaloProps) {
  const progress = clampPercent(percent);
  const angle = (progress / 100) * 2 * Math.PI;
  const paused = status === "paused";
  const radius = 104;
  return (
    <div
      className={paused ? "focus-halo paused" : "focus-halo running"}
      role="timer"
      aria-label={`${minutes} minutes and ${seconds} seconds remaining`}
    >
      <svg className="focus-halo-ring" viewBox="0 0 240 240" fill="none" aria-hidden="true">
        <circle className="focus-halo-track" cx="120" cy="120" r={radius} />
        <circle
          className="focus-halo-progress"
          cx="120" cy="120" r={radius}
          pathLength="100"
          strokeDasharray="100"
          strokeDashoffset={100 - progress}
        />
        <circle
          className="focus-halo-orb"
          cx={120 + radius * Math.sin(angle)}
          cy={120 - radius * Math.cos(angle)}
          r="6"
        />
      </svg>
      <span className="focus-halo-center">
        <strong>{String(minutes).padStart(2, "0")}:{String(seconds).padStart(2, "0")}</strong>
        <small>{paused ? "paused" : "remaining"}</small>
      </span>
    </div>
  );
}

export function AnimatedCheckmark({ checked, className = "" }: { checked: boolean; className?: string }) {
  return (
    <span className={`animated-check${checked ? " checked" : ""} ${className}`.trim()} aria-hidden="true">
      <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round">
        <path className="animated-check-path" d="M6.5 12.5l3.5 3.5 7.5-8" />
      </svg>
    </span>
  );
}

export function CelebrationBurst({ triggerKey }: { triggerKey: number }) {
  if (triggerKey <= 0) return null;
  return (
    <span className="celebration-burst" key={triggerKey} aria-hidden="true" style={{ pointerEvents: "none" }}>
      {Array.from({ length: 8 }, (_, index) => (
        <span
          key={index}
          className="burst-particle"
          style={{ "--angle": `${index * 45}deg`, "--dist": index % 2 ? "24px" : "32px" } as CSSProperties}
        />
      ))}
    </span>
  );
}

export function ViewTransition({ viewKey, children }: { viewKey: Key; children: ReactNode }) {
  return <div className="view-transition" key={viewKey}>{children}</div>;
}
