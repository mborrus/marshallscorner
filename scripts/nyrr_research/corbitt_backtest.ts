// Corbitt 15K backtest: for each past season, rerun the model as it stood just
// before the Corbitt and compare its predicted 1st/2nd/3rd team averages (and
// each team's own predicted time) with what happened.
// YEARS=2023,2024,2025 DIV=BM npx tsx scripts/nyrr_research/corbitt_backtest.ts
import { collectDivision, collectHistory, collectPastScores } from '../../src/lib/nyrr/collect';
import { prepareSimulation, seasonAsOf, simulateSeason, paramsForDivision } from '../../src/lib/nyrr/model';

const YEARS = (process.env.YEARS ?? '2023,2024,2025,2026').split(',').map(Number);
const DIV = process.env.DIV ?? 'BM';
const G = DIV.endsWith('M') ? 'M' : 'W';
const SIMS = 20000;
const fmt = (s: number) => {
  s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return (h ? `${h}:${String(m).padStart(2, '0')}` : `${m}`) + `:${String(x).padStart(2, '0')}`;
};
let seed = 12345;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const normal = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
const q = (a: number[], f: number) => a[Math.min(a.length - 1, Math.floor(a.length * f))];

(async () => {
  const teamErr: number[] = [];
  for (const year of YEARS) {
    const season = await collectDivision(year, DIV, G);
    const params = paramsForDivision(DIV);
    const codes = season.teams.map((t) => t.teamCode);
    const done = season.races.filter((r) => r.published);
    const corbitt = season.races.find((r) => /corbitt/i.test(r.eventName))!;
    const ran = done.some((r) => r.eventCode === corbitt.eventCode);
    const n = ran ? done.findIndex((r) => r.eventCode === corbitt.eventCode) : done.length;
    const asOf = seasonAsOf(season.races, n);
    const attendance = { [corbitt.eventCode]: (await collectHistory(corbitt, codes, G, [year - 1, year - 2])).history };
    const past = await collectPastScores(year, codes, G);
    const { simTeams, simRaces } = prepareSimulation(season.teams, asOf, attendance, params, past);
    const race = simRaces.find((r) => r.race.eventCode === corbitt.eventCode)!;
    // Same last-race effect the live page uses (teams still in a promotion or title fight run a bit faster)
    const { inFight } = simulateSeason(simTeams, [race], '', 3000, 1, { ...params, droppedRaces: 0 });

    const order: number[][] = [[], [], []];
    const perTeam: number[][] = simTeams.map(() => []);
    for (let s = 0; s < SIMS; s++) {
      const xs: number[] = [];
      simTeams.forEach((t, i) => {
        const f = t.fit[corbitt.eventCode];
        if (!f || rand() >= t.fieldProb[corbitt.eventCode]) return;
        const k = race.strengthScale;
        const sigma = Math.sqrt(k * k * f.sigma * f.sigma + race.extraSigma ** 2);
        const shift = inFight.includes(t.teamCode) ? params.lastRaceFightShift : 0;
        const x = race.targetEffect + shift + k * (f.strength + f.strengthSe * normal()) + sigma * normal();
        xs.push(x);
        perTeam[i].push(x);
      });
      xs.sort((a, b) => a - b);
      for (let p = 0; p < 3; p++) if (xs[p] !== undefined) order[p].push(Math.exp(xs[p]));
    }
    order.forEach((o) => o.sort((a, b) => a - b));

    const actual = season.teams
      .map((t) => t.races[corbitt.eventCode]?.score)
      .filter((x): x is number => x != null)
      .map(Math.exp)
      .sort((a, b) => a - b);
    console.log(`\n${year} ${DIV}${ran ? '' : ' (not run yet)'}  in fight: ${inFight.join(', ') || 'none'}`);
    for (let p = 0; p < 3; p++) {
      const o = order[p];
      const a = actual[p];
      const pct = a ? o.filter((x) => x < a).length / o.length : NaN;
      console.log(
        `  ${p + 1}: predicted ${fmt(q(o, 0.5))} (10-90%: ${fmt(q(o, 0.1))}-${fmt(q(o, 0.9))})` +
          (a ? `  actual ${fmt(a)}  miss ${a > q(o, 0.5) ? '+' : '-'}${fmt(Math.abs(a - q(o, 0.5)))}  (actual at ${Math.round(pct * 100)}th pct)` : ''),
      );
    }
    if (ran)
      season.teams.forEach((t, i) => {
        const a = t.races[corbitt.eventCode]?.score;
        if (a == null || !perTeam[i].length) return;
        const med = [...perTeam[i]].sort((x, y) => x - y)[Math.floor(perTeam[i].length / 2)];
        teamErr.push(a - med);
        console.log(`     ${t.teamName.padEnd(32)} predicted ${fmt(Math.exp(med))}  actual ${fmt(Math.exp(a))}`);
      });
  }
  if (teamErr.length) {
    const mean = teamErr.reduce((s, x) => s + x, 0) / teamErr.length;
    const rms = Math.sqrt(teamErr.reduce((s, x) => s + x * x, 0) / teamErr.length);
    console.log(`\nPer team, all years: n=${teamErr.length}, average ${(mean * 100).toFixed(1)}% (+ = slower than predicted), typical miss ${(rms * 100).toFixed(1)}%`);
  }
})();
