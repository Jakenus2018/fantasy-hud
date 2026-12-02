// Energy needs and daily targets.
// BMR: Mifflin–St Jeor. TDEE = BMR × activity. 1 lb of fat ≈ 3,500 kcal, so
// 2 lb/week ≈ 1,000 kcal/day below TDEE.

export const LB = 0.45359237;     // kg per lb
export const IN = 2.54;           // cm per inch

export const ACTIVITY = [
  { f: 1.2, l: 'Sedentary', d: 'Desk job, little walking' },
  { f: 1.375, l: 'Lightly active', d: 'On your feet some, or light exercise 1–3×/week' },
  { f: 1.55, l: 'Moderately active', d: 'Exercise 3–5×/week' },
  { f: 1.725, l: 'Very active', d: 'Hard exercise 6–7×/week' },
  { f: 1.9, l: 'Extremely active', d: 'Physical job plus training' },
];
export const SPLITS = {
  hp: { l: 'High protein', p: 40, c: 30, f: 30 },
  balanced: { l: 'Balanced', p: 30, c: 40, f: 30 },
  lowcarb: { l: 'Low carb', p: 35, c: 20, f: 45 },
  keto: { l: 'Keto', p: 25, c: 5, f: 70 },
};
export const RATES = [0.5, 1, 1.5, 2];

export function defaultProfile() {
  return { sex: 'm', age: 30, cm: 178, kg: 90, goalKg: 0, act: 1.2, rate: 2, split: 'hp', custom: 0, floor: true, units: 'us' };
}

export function plan(p, kg) {
  if (!p) return null;
  kg = kg || p.kg;
  const bmr = 10 * kg + 6.25 * p.cm - 5 * p.age + (p.sex === 'f' ? -161 : 5);
  const tdee = bmr * (p.act || 1.2);
  const rate = p.rate == null ? 2 : p.rate;
  const deficit = rate * 500;
  const minK = p.sex === 'f' ? 1200 : 1500;
  let target = tdee - deficit, floored = false;
  if (p.floor !== false && target < minK) { target = minK; floored = true; }
  const custom = +p.custom > 0;
  if (custom) { target = +p.custom; floored = false; }
  target = Math.round(target / 10) * 10;
  const effRate = Math.max(0, (tdee - target) * 7 / 3500);
  const sp = SPLITS[p.split] || SPLITS.hp;
  const lb = kg / LB;
  const goals = {
    kcal: target,
    pro: Math.round(target * sp.p / 100 / 4),
    carb: Math.round(target * sp.c / 100 / 4),
    fat: Math.round(target * sp.f / 100 / 9),
    fib: Math.round(target / 1000 * 14),
    sat: Math.round(target * 0.1 / 9),
    sod: 2300,
  };
  const waterOz = Math.min(128, Math.max(64, Math.round(lb / 2 / 8) * 8));
  let weeksToGoal = null;
  if (p.goalKg > 0 && p.goalKg < kg && effRate > 0) weeksToGoal = (kg - p.goalKg) / LB / effRate;
  return { bmr, tdee, rate, deficit, target, floored, minK, custom, effRate, goals, split: sp, waterOz, weeksToGoal, bmi: kg / Math.pow(p.cm / 100, 2) };
}
