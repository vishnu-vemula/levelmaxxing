import type { Activity, Workout } from '@levelmaxing/contracts';
import { dateKey } from '../local-date.ts';

export function trainingSummary(history: readonly Workout[], firstDay: string, lastDay: string) {
  const byDay = new Map<string, number>();
  const strongest = new Map<string, { name: string; grams: number; reps: number }>();
  let sessions = 0;
  let sets = 0;
  for (const workout of history) {
    if (!workout.finishedAt) continue;
    const day = dateKey(new Date(workout.finishedAt));
    if (day < firstDay || day > lastDay) continue;
    sessions++;
    byDay.set(day, (byDay.get(day) ?? 0) + 1);
    for (const exercise of workout.exercises) {
      const name = exercise.name.trim().toLowerCase();
      for (const set of exercise.logged) {
        sets++;
        if (!set.grams) continue;
        const best = strongest.get(name);
        if (!best || best.grams < set.grams || (best.grams === set.grams && best.reps < set.reps)) {
          strongest.set(name, { name: exercise.name, grams: set.grams, reps: set.reps });
        }
      }
    }
  }
  const top = [...strongest.values()].sort((left, right) => right.grams - left.grams).slice(0, 5);
  return { byDay, sessions, sets, top };
}

export function activitySummary(activities: readonly Activity[], dates: readonly string[]) {
  const byDate = new Map(dates.map(date => [date, 0]));
  const byType = new Map<string, number>();
  let minutes = 0;
  for (const activity of activities) {
    const prior = byDate.get(activity.date);
    if (prior === undefined) continue;
    byDate.set(activity.date, prior + activity.minutes);
    const group = activityTypes.find(type => type.examples.some(name => name.toLowerCase() === activity.name.trim().toLowerCase()));
    const key = group?.type ?? 'Other activity';
    byType.set(key, (byType.get(key) ?? 0) + activity.minutes);
    minutes += activity.minutes;
  }
  return { byDate, byType, minutes };
}

export const activityTypes = [
  { type: 'Aerobic', examples: ['Walking', 'Cycling', 'Swimming', 'Running'] },
  { type: 'Strength', examples: ['Resistance training'] },
  { type: 'Mobility', examples: ['Mobility exercises', 'Stretching'] },
  { type: 'Balance', examples: ['Balance practice'] },
] as const;
