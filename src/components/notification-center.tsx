"use client";

import { useEffect } from "react";
import { useAppearance } from "@/components/appearance-provider";
import { LifeOsIcon } from "@/components/icons";
import type { PlannerSnapshot } from "@/domain/planner";
import type { SearchDestination } from "@/domain/search";

export type PlannerNotification = {
  id: string;
  icon: string;
  title: string;
  detail: string;
  action: string;
  view: SearchDestination | "review";
  urgency: "now" | "soon" | "gentle";
};

type NotificationCenterProps = {
  notifications: PlannerNotification[];
  open: boolean;
  onClose: () => void;
  onNavigate: (view: SearchDestination | "review") => void;
};

export function NotificationCenter({ notifications, open, onClose, onNavigate }: NotificationCenterProps) {
  const { play } = useAppearance();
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

  function choose(notification: PlannerNotification) {
    play("tap");
    onNavigate(notification.view);
    onClose();
  }

  return (
    <div className="modal-layer notification-layer" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) { play("modalClose"); onClose(); } }}>
      <section className="notification-panel" role="dialog" aria-modal="true" aria-labelledby="notification-heading">
        <header className="notification-head">
          <div>
            <p className="section-kicker">ATTENTION CENTER</p>
            <h2 id="notification-heading">What deserves a glance?</h2>
            <p>Only actionable signals—no manufactured urgency.</p>
          </div>
          <button className="modal-close" type="button" onClick={() => { play("modalClose"); onClose(); }} aria-label="Close notifications"><LifeOsIcon name="close" size={18} /></button>
        </header>

        {notifications.length ? (
          <div className="notification-list" role="list" aria-label={`${notifications.length} items needing attention`}>
            {notifications.map((notification) => (
              <article className={`notification-card ${notification.urgency}`} role="listitem" key={notification.id}>
                <span className="notification-icon" aria-hidden="true">{notification.icon}</span>
                <div>
                  <span className="notification-urgency">{notification.urgency === "now" ? "Needs attention" : notification.urgency === "soon" ? "Coming up" : "Gentle reminder"}</span>
                  <h3>{notification.title}</h3>
                  <p>{notification.detail}</p>
                </div>
                <button className="secondary-button" type="button" onClick={() => choose(notification)}>{notification.action} →</button>
              </article>
            ))}
          </div>
        ) : (
          <div className="notification-empty">
            <span aria-hidden="true">✓</span>
            <h3>Your attention list is clear.</h3>
            <p>Nothing in LIFE OS needs an immediate decision. You can stay with what you are doing.</p>
          </div>
        )}

        <footer className="notification-foot">This center updates from your private planner records. Email reminders will remain off until you explicitly choose them.</footer>
      </section>
    </div>
  );
}

export function buildNotifications(snapshot: PlannerSnapshot): PlannerNotification[] {
  const notifications: PlannerNotification[] = [];
  const today = snapshot.reflection.today;

  if (snapshot.overdueCount > 0) {
    notifications.push({ id: "overdue", icon: "!", title: counted(snapshot.overdueCount, "overdue task", "overdue tasks"), detail: "These tasks passed their due time and still need a decision.", action: "Review week", view: "week", urgency: "now" });
  }
  if (snapshot.dueTodayCount > 0) {
    notifications.push({ id: "due-today", icon: "●", title: counted(snapshot.dueTodayCount, "task due today", "tasks due today"), detail: "Check whether each task still belongs in today's capacity.", action: "Open Today", view: "today", urgency: "now" });
  }
  if (snapshot.inboxCount > 0) {
    notifications.push({ id: "inbox", icon: "↘", title: counted(snapshot.inboxCount, "capture ready to clarify", "captures ready to clarify"), detail: "Decide what each capture means when you have room—not before.", action: "Process one", view: "gtd", urgency: snapshot.inboxCount >= 10 ? "soon" : "gentle" });
  }
  const followUps=snapshot.gtd.waitingFor.filter((task)=>task.followUpOn&&daysFrom(today,task.followUpOn)<=0);
  if(followUps.length) notifications.push({id:"gtd-follow-up",icon:"→",title:counted(followUps.length,"Waiting For follow-up is ready","Waiting For follow-ups are ready"),detail:"A gentle check may be useful. Nothing is marked late.",action:"Review Waiting For",view:"gtd",urgency:"gentle"});
  const stalledProjects=snapshot.gtd.projects.filter((project)=>project.needsNextAction);
  if(stalledProjects.length) notifications.push({id:"gtd-projects",icon:"◇",title:counted(stalledProjects.length,"project needs a next action","projects need a next action"),detail:"Give each active project one visible place to restart.",action:"Review projects",view:"gtd",urgency:"gentle"});

  const routineCheckIns = Math.max(0, snapshot.routines.routines.length - snapshot.routines.completedToday - snapshot.routines.minimumToday - snapshot.routines.intentionalSkipToday);
  if (routineCheckIns > 0) {
    notifications.push({ id: "routines", icon: "↻", title: counted(routineCheckIns, "routine awaiting a check-in", "routines awaiting a check-in"), detail: "Minimum versions and intentional skips both count as valid decisions.", action: "Check routines", view: "routines", urgency: "gentle" });
  }

  if (isSunday(today) && !snapshot.review.completed) {
    notifications.push({ id: "weekly-review", icon: "✓", title: "Your weekly review is ready", detail: "Close loose loops and give next week one clear intention.", action: "Start review", view: "review", urgency: "soon" });
  }

  snapshot.outcomes.goals.flatMap((goal) => goal.projects).flatMap((project) => project.milestones)
    .filter((milestone) => !milestone.completed && milestone.targetDate && daysFrom(today, milestone.targetDate) >= 0 && daysFrom(today, milestone.targetDate) <= 7)
    .slice(0, 3)
    .forEach((milestone) => notifications.push({ id: `milestone:${milestone.id}`, icon: "◇", title: milestone.title, detail: `Milestone due ${relativeDay(today, milestone.targetDate as string)}.`, action: "Open outcomes", view: "outcomes", urgency: daysFrom(today, milestone.targetDate as string) <= 2 ? "now" : "soon" }));

  snapshot.money.subscriptions
    .filter((subscription) => subscription.nextRenewalOn && daysFrom(today, subscription.nextRenewalOn) >= 0 && daysFrom(today, subscription.nextRenewalOn) <= 7)
    .slice(0, 3)
    .forEach((subscription) => notifications.push({ id: `subscription:${subscription.id}`, icon: "¤", title: `${subscription.name} renews ${relativeDay(today, subscription.nextRenewalOn as string)}`, detail: `${subscription.amount.toLocaleString()} ${subscription.currency} · ${subscription.cadence}`, action: "Review money", view: "money", urgency: daysFrom(today, subscription.nextRenewalOn as string) <= 2 ? "now" : "soon" }));

  if (snapshot.money.safeToSpend < 0) {
    notifications.push({ id: "budget", icon: "¤", title: "Your planned spending is over capacity", detail: `Review ${Math.abs(snapshot.money.safeToSpend).toLocaleString()} ${snapshot.money.currency} before adding new commitments.`, action: "Review money", view: "money", urgency: "now" });
  }

  const order = { now: 0, soon: 1, gentle: 2 } as const;
  return notifications.sort((left, right) => order[left.urgency] - order[right.urgency]).slice(0, 12);
}

function counted(count: number, singular: string, plural: string) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function isSunday(date: string) {
  return new Date(`${date}T12:00:00`).getDay() === 0;
}

function daysFrom(from: string, to: string) {
  return Math.round((new Date(`${to}T12:00:00`).getTime() - new Date(`${from}T12:00:00`).getTime()) / 86_400_000);
}

function relativeDay(from: string, to: string) {
  const days = daysFrom(from, to);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  return `in ${days} days`;
}
