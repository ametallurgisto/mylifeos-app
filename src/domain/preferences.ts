export type ReminderFrequency = "daily" | "weekly";

export type PlannerPreferences = {
  displayName: string;
  timezone: string;
  dailyCapacityMinutes: number;
  weekStartsOn: number;
  guidedMode: boolean;
  reducedMotion: boolean;
  emailOptIn: boolean;
  reminderFrequency: ReminderFrequency;
  reminderTime: string;
  quietHoursStart: string;
  quietHoursEnd: string;
};
