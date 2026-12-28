"use client";

import { useEffect, useState } from "react";
import { useAppearance } from "@/components/appearance-provider";
import { LifeOsIcon } from "@/components/icons";
import type { AttentionItem, AttentionSummary, AttentionUrgency, TriageAction } from "@/domain/attention";

type NotificationCenterProps = {
  items: AttentionItem[];
  summary: AttentionSummary;
  open: boolean;
  busyId: string | null;
  snoozedCount: number;
  onClose: () => void;
  onAction: (item: AttentionItem, action: TriageAction) => void;
  onRestoreSnoozed: () => void;
};

type TriageFilter = "all" | AttentionUrgency;

export function NotificationCenter({
  items,
  summary,
  open,
  busyId,
  snoozedCount,
  onClose,
  onAction,
  onRestoreSnoozed,
}: NotificationCenterProps) {
  const { play } = useAppearance();
  const [filter, setFilter] = useState<TriageFilter>("all");

  useEffect(() => {
    if (!open) return;
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        play("modalClose");
        onClose();
      }
    }
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [onClose, open, play]);

  if (!open) return null;

  const nonZeroBuckets = [summary.nowCount, summary.soonCount, summary.gentleCount].filter((count) => count > 0).length;
  const effectiveFilter: TriageFilter = filter === "all" || items.some((item) => item.urgency === filter) ? filter : "all";
  const visibleItems = effectiveFilter === "all" ? items : items.filter((item) => item.urgency === effectiveFilter);

  const filterOptions: Array<{ id: TriageFilter; label: string; count: number }> = [
    { id: "all", label: "All", count: summary.total },
    ...(summary.nowCount > 0 ? [{ id: "now" as const, label: "Now", count: summary.nowCount }] : []),
    ...(summary.soonCount > 0 ? [{ id: "soon" as const, label: "Soon", count: summary.soonCount }] : []),
    ...(summary.gentleCount > 0 ? [{ id: "gentle" as const, label: "Gentle", count: summary.gentleCount }] : []),
  ];

  return (
    <div
      className="modal-layer notification-layer"
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) {
          play("modalClose");
          onClose();
        }
      }}
    >
      <section className="notification-panel" role="dialog" aria-modal="true" aria-labelledby="notification-heading">
        <p className="sr-only" aria-live="polite">
          {summary.total === 0
            ? "Your attention list is clear."
            : `${summary.total} ${summary.total === 1 ? "item needs" : "items need"} attention.`}
        </p>

        <header className="notification-head">
          <div>
            <p className="section-kicker">ATTENTION CENTER</p>
            <h2 id="notification-heading">What deserves a glance?</h2>
            <p>Resolve items inline in one click—no manufactured urgency.</p>
          </div>
          <button
            className="modal-close"
            type="button"
            onClick={() => {
              play("modalClose");
              onClose();
            }}
            aria-label="Close notifications"
          >
            <LifeOsIcon name="close" size={18} />
          </button>
        </header>

        {items.length > 0 && nonZeroBuckets >= 2 && (
          <div className="triage-filters" role="group" aria-label="Filter attention items">
            {filterOptions.map((option) => (
              <button
                key={option.id}
                type="button"
                className={`triage-filter-btn ${effectiveFilter === option.id ? "active" : ""}`}
                aria-pressed={effectiveFilter === option.id}
                onClick={() => {
                  play("tap");
                  setFilter(option.id);
                }}
              >
                {option.label} ({option.count})
              </button>
            ))}
          </div>
        )}

        {visibleItems.length > 0 ? (
          <div className="notification-list" role="list" aria-label={`${visibleItems.length} items needing attention`}>
            {visibleItems.map((item) => {
              const isBusy = busyId === item.id;
              return (
                <article className={`notification-card ${item.urgency}`} role="listitem" key={item.id}>
                  <span className="notification-icon" aria-hidden="true">
                    <LifeOsIcon name={item.icon} size={18} />
                  </span>
                  <div className="notification-card-body">
                    <span className="notification-urgency">{item.urgencyLabel}</span>
                    <h3>{item.title}</h3>
                    <p>{item.detail}</p>
                    <div className="triage-actions">
                      {item.actions.map((action) => (
                        <button
                          key={action.id}
                          className={`triage-btn ${action.tone}`}
                          type="button"
                          disabled={isBusy}
                          onClick={() => onAction(item, action)}
                        >
                          {action.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="notification-empty">
            <span aria-hidden="true">
              <LifeOsIcon name="check" size={24} />
            </span>
            <h3>Your attention list is clear.</h3>
            <p>Nothing in LIFE OS needs an immediate decision. You can stay with what you are doing.</p>
          </div>
        )}

        <footer className="notification-foot">
          {snoozedCount > 0 && (
            <div className="triage-snoozed-bar">
              <span>{snoozedCount} tucked away for today</span>
              <button
                className="triage-restore-btn"
                type="button"
                onClick={() => {
                  play("tap");
                  onRestoreSnoozed();
                }}
              >
                Show again
              </button>
            </div>
          )}
          This center updates from your private planner records. Email reminders will remain off until you explicitly choose them.
        </footer>
      </section>
    </div>
  );
}
