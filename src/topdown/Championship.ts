import type { Course, Sky } from './Courses';
import type { TDDifficulty } from './TopDownTypes';

type Leg = [Course, Sky, TDDifficulty];
export const cups: { name: string; legs: Leg[] }[] = [
  { name: 'Western Cup', legs: [['city','clear','light'], ['hills','night','light'], ['coast','rain','moderate']] },
  { name: 'Monsoon Masters', legs: [['hills','rain','moderate'], ['city','storm','heavy'], ['coast','storm','heavy']] },
];
export const awards = [
  ['First flag', 'Finish a solo event'],
  ['Clean line', 'Finish with at least 90% body'],
  ['Night shift', 'Finish in night rain'],
  ['Close calls', 'Finish with five near misses'],
  ['Front runner', 'Beat all three rivals'],
  ['Double crown', 'Win both championships'],
] as const;
export type Progress = {
  cup: number; leg: number; points: Record<string, number>;
  titles: number[]; earned: number[]; finishes: number; xp: number;
};
export function newProgress(): Progress {
  return { cup: 0, leg: 0, points: { You: 0, Mira: 0, Dev: 0, Adi: 0 }, titles: [], earned: [], finishes: 0, xp: 0 };
}
export function standings(p: Progress) {
  return Object.entries(p.points).sort((a,b)=>b[1]-a[1]).map(([name,score])=>name+' '+score).join(' · ');
}
export function completeEvent(p: Progress, tour: boolean, order: string[], clean: boolean, storm: boolean, misses: number) {
  const messages: string[] = [];
  let result;
  let bonus = 0;
  const won = order[0] === 'You';
  p.finishes++;
  p.xp += 100 + (won ? 50 : 0) + (clean ? 25 : 0);
  if (tour) {
    const cup = cups[p.cup];
    order.forEach((name,i)=>p.points[name] += [10,7,5,3][i]);
    // Capture the final table before advancing the cup resets the points.
    result = { title: cup.name + ' · Round ' + (p.leg + 1) + '/' + cup.legs.length,
      final: p.leg + 1 === cup.legs.length, points: { ...p.points } };
    if (++p.leg === cup.legs.length) {
      const champion = p.points.You === Math.max(...Object.values(p.points));
      if (champion) {
        if (!p.titles.includes(p.cup)) p.titles.push(p.cup);
        bonus += 400;
        p.xp += 250;
        messages.push('Cup won · +400 CR');
        p.cup = (p.cup+1) % cups.length;
      } else messages.push('Cup complete · Try again for the title');
      p.points = newProgress().points;
      p.leg = 0;
    }
  }
  [true,clean,storm,misses >= 5,won,p.titles.length === cups.length].forEach((met,i)=>{
    if (!met || p.earned.includes(i)) return;
    p.earned.push(i);
    bonus += 75;
    p.xp += 50;
    messages.push(awards[i][0] + ' · +75 CR');
  });
  return {bonus, messages, result};
}
