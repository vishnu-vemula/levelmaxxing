// Original adult general-fitness templates informed by ACSM's 2026 position stand
// and the HHS Physical Activity Guidelines, 2nd edition, chapters 4 and 7.
export const trainingSources = [
  { title: 'ACSM resistance training guidance for healthy adults', url: 'https://acsm.org/resistance-training-guidelines-update-2026/' },
  { title: 'HHS Physical Activity Guidelines, 2nd edition', url: 'https://odphp.health.gov/sites/default/files/2019-09/Physical_Activity_Guidelines_2nd_edition.pdf' },
] as const;
export const trainingSafety = 'Warm up with easy movement and a light practice set. Rest longer if needed. Stop a movement that causes sharp or worsening pain. Ask a clinician to adapt training around an injury or activity restriction.';
export const aerobicGuidance = 'If you are starting out, try 5–10 minutes of comfortable walking or cycling. Build time gradually. At a moderate effort you can talk but singing is difficult. A longer-term adult goal is 150 minutes of moderate aerobic activity per week.';

const foundation = [
  ['Chair sit-to-stand', 1, 8, 90], ['Wall push-up', 1, 8, 90],
  ['Supported one-arm row', 1, 8, 90], ['Glute bridge', 1, 8, 90], ['Standing calf raise', 1, 8, 60],
] as const;

export const starterRoutines = [
  {
    level: 'Beginner', name: 'Chair and light-weight foundations', equipment: 'Sturdy chair, wall and a light weight',
    guidance: 'Start with one set per movement on two spaced days. Brace the chair against a wall. For rows, support one hand and log reps per side. Enter zero load for bodyweight movements. Finish with several reps in reserve. When sessions feel easy and you have recovered, try one more rep.',
    days: [[1, 'Foundations A', foundation], [4, 'Foundations B', foundation]],
  },
  {
    level: 'Intermediate', name: 'Dumbbell full body', equipment: 'Dumbbells and a bench',
    guidance: 'For people comfortable with dumbbell technique. Leave about two good reps in reserve. When all sets feel controlled across two sessions, add one rep or the smallest available load. Use the same load again if recovery is slow.',
    days: [
      [1, 'Full Body A', [['Goblet squat', 3, 8, 90], ['Dumbbell bench press', 3, 10, 90], ['One-arm dumbbell row', 3, 10, 90]]],
      [4, 'Full Body B', [['Dumbbell Romanian deadlift', 3, 8, 120], ['Dumbbell shoulder press', 2, 10, 90],
        ['Chest-supported dumbbell row', 2, 10, 90], ['Reverse lunge', 2, 8, 90]]],
    ],
  },
  {
    level: 'Advanced', name: 'Barbell upper / lower', equipment: 'Rack with safeties, bench, barbell, dumbbells and cable station',
    guidance: 'For experienced lifters already recovering well between lifting days. Use familiar working loads with one to three reps in reserve. Increase one lift at a time after repeatable sets. During a week of poor recovery, reduce load or omit a set.',
    days: [
      [1, 'Upper A', [['Barbell bench press', 3, 6, 180], ['Seated cable row', 3, 8, 120], ['Dumbbell shoulder press', 2, 10, 120]]],
      [2, 'Lower A', [['Back squat', 3, 6, 180], ['Dumbbell Romanian deadlift', 3, 8, 150], ['Standing calf raise', 2, 12, 90]]],
      [4, 'Upper B', [['Dumbbell bench press', 3, 8, 150], ['Lat pulldown', 3, 8, 120], ['Chest-supported dumbbell row', 2, 10, 120]]],
      [5, 'Lower B', [['Barbell Romanian deadlift', 3, 6, 180], ['Split squat', 3, 8, 120], ['Dead bug', 2, 8, 60]]],
    ],
  },
] as const;

const movements = [
  { type: 'Squat', names: ['Chair sit-to-stand', 'Hand-assisted chair stand', 'Back squat', 'Goblet squat', 'Front squat', 'Leg press'] },
  { type: 'Horizontal push', names: ['Wall push-up', 'Wall push-up with feet closer to wall', 'Barbell bench press', 'Dumbbell bench press', 'Machine chest press', 'Push-up'] },
  { type: 'Horizontal pull', names: ['Supported one-arm row', 'Light supported one-arm row', 'Barbell row', 'One-arm dumbbell row', 'Seated cable row', 'Chest-supported dumbbell row'] },
  { type: 'Hip hinge', names: ['Romanian deadlift', 'Dumbbell Romanian deadlift', 'Barbell Romanian deadlift'] },
  { type: 'Hip extension', names: ['Glute bridge', 'Standing supported hip extension', 'Hip thrust'] },
  { type: 'Vertical push', names: ['Dumbbell shoulder press', 'Seated barbell overhead press', 'Machine shoulder press'] },
  { type: 'Vertical pull', names: ['Lat pulldown', 'Assisted pull-up'] },
  { type: 'Single-leg strength', names: ['Reverse lunge', 'Split squat', 'Step-up'] },
  { type: 'Calf strength', names: ['Standing calf raise', 'Seated calf raise'] },
  { type: 'Trunk control', names: ['Dead bug', 'Bird dog'] },
];

function movementFor(name: string) {
  const key = name.trim().toLowerCase();
  return movements.find(group => group.names.some(item => item.toLowerCase() === key));
}

export function exerciseType(name: string) { return movementFor(name)?.type; }

export function alternativesFor(name: string): readonly string[] {
  const group = movementFor(name);
  if (!group) return [];
  const key = name.trim().toLowerCase();
  // Foundation movements have an easier variation with the same home equipment.
  const beginnerPair = group.names.slice(0, 2);
  const isFoundation = foundation.some(([exercise]) => exercise === group.names[0]) &&
    beginnerPair.some(variation => variation.toLowerCase() === key);
  return (isFoundation ? beginnerPair : group.names).filter(item => item.toLowerCase() !== key);
}
