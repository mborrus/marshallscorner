// Night at the Races 2025–26: club points from the Armory (AthleticLIVE) results, and what a
// club would have scored by putting one man and one woman in every field event and finishing
// last among the scorers. Writes content/nyrr/night-at-the-races-2025-26.json for /nyrr/night-at-the-races.
// npx tsx scripts/nyrr_research/nar_field_events.ts
// Uses only the per-event result files the public armorytrack.live pages load.
import { writeFileSync } from 'node:fs';

const MEETS: Record<string, { label: string; date: string }> = {
  '54921': { label: '#1', date: '2025-12-04' },
  '54936': { label: '#2', date: '2025-12-18' },
  '54948': { label: '#3', date: '2025-12-30' },
  '54952': { label: '#4', date: '2026-01-08' },
  '54982': { label: '#5', date: '2026-02-12' },
  '58421': { label: 'Champs', date: '2026-03-20' },
};
// Event ids per meet, copied from each meet's results page on armorytrack.live
const EVENT_IDS: Record<string, string[]> = {"54921": ["2175133", "2175134", "2175135", "2175137", "2175138", "2175139", "2175140", "2175141", "2175142", "2175143", "2175144", "2175145", "2175146", "2175147", "2175148", "2175149"], "54936": ["2186898", "2186899", "2186900", "2186901", "2186902", "2186903", "2186904", "2186905", "2186906", "2186907", "2186908", "2186909", "2186910", "2186911", "2186912", "2186913", "2186914", "2186915", "2186916", "2186917", "2186918", "2186919", "2186920", "2187112", "2187115"], "54948": ["2190835", "2190836", "2190837", "2190838", "2190839", "2190840", "2190842", "2190843", "2190844", "2190845", "2190846", "2190847", "2190848", "2190849", "2190850", "2190851", "2190852", "2190887"], "54952": ["2198246", "2198247", "2198248", "2198250", "2198251", "2198252", "2198254", "2198255", "2198257", "2198258", "2198259", "2198261", "2198262", "2198263", "2198265", "2198266", "2198532", "2198533", "2198561", "2198564", "2198583", "2198716", "2198717"], "54982": ["2251099", "2251100", "2251101", "2251102", "2251103", "2251104", "2251105", "2251106", "2251107", "2251108", "2251109"], "58421": ["2346872", "2346873", "2346874", "2346875", "2346876", "2346877", "2346878", "2346879", "2346880", "2346881", "2346882", "2346883", "2346884", "2346885", "2346886", "2346887", "2346888", "2346889", "2346890", "2346891", "2346892", "2346893", "2348129", "2348536"]};

const EVENTS = ['High Jump', 'Long Jump', 'Shot Put', 'Weight Throw', '1000m', '1500m', '3000m', '5000m', '600m', '800m', '400m', '200m', '60m', 'Mile'];
const FIELD = EVENTS.slice(0, 4);
const POINTS = [10, 8, 6, 5, 4, 3, 2, 1];
// Same club under different spellings
const ALIAS: Record<string, string> = {
  '212athleticsaucony': '212 Athletics', '212athletics': '212 Athletics',
  bioknightsathletics: 'BioKnights Athletics',
  cptctracksmith: 'Central Park TC', centralparktctracksmith: 'Central Park TC',
  gptc: 'Greater Philly TC', greaterphiladelphiatc: 'Greater Philly TC', greaterphillytc: 'Greater Philly TC',
  midastouch: 'Midas Touch', nlac: 'NLAC', shoreac: 'Shore AC',
  upstateelitetc: 'Upstate Elite TC', upstateelitetrackclub: 'Upstate Elite TC',
  yeshivaruns: 'Yeshiva Runs', yeshivarunstc: 'Yeshiva Runs', manhattantc: 'Manhattan TC',
};
const club = (n = '') => ALIAS[n.toLowerCase().replace(/[^a-z0-9]/g, '')] ?? n;
const eventOf = (n: string) => EVENTS.find((e) => n.includes(e)) ?? (/mile/i.test(n) ? 'Mile' : null);
const genderOf = (n: string) => {
  const w = n.split(/\s+/);
  if (w.some((t) => ['Female', 'F', 'Women'].includes(t))) return 'W';
  if (w.some((t) => ['Male', 'M', 'Men'].includes(t))) return 'M';
  return null;
};
const meters = (m: string) => {
  const x = parseFloat(m.replace(/^X/, ''));
  return Number.isFinite(x) ? x : null;
};

type Result = { pt?: number; m?: string; a: { i: number; t?: { n?: string } } };
type Doc = { n: string; mi: number; r?: Result[] };

(async () => {
  const docs: Doc[] = [];
  for (const ids of Object.values(EVENT_IDS)) {
    for (const id of ids) {
      const res = await fetch(`https://data.athletic.live/ind_res_list/_doc/${id}`);
      if (!res.ok) throw new Error(`event ${id}: HTTP ${res.status}`);
      docs.push(((await res.json()) as { _source: Doc })._source);
    }
  }

  // Team totals. An athlete can appear in a combined doc and a men's or women's doc, or in a
  // 60m prelim and final, so keep each athlete's best points per meet and event.
  const best = new Map<string, { pt: number; team: string }>();
  const field = new Map<string, { meet: string; event: string; gender: string; scorers: Result[]; entrants: number }>();
  for (const d of docs) {
    const meet = MEETS[String(d.mi)];
    const event = eventOf(d.n);
    if (!meet || !event) continue;
    const gender = genderOf(d.n);
    const results = d.r ?? [];
    if (FIELD.includes(event) && gender) {
      field.set(`${meet.label}|${event}|${gender}`, {
        meet: meet.label, event, gender,
        scorers: results.filter((x) => (x.pt ?? 0) > 0),
        entrants: results.filter((x) => meters(x.m ?? '') !== null).length,
      });
    }
    for (const x of results) {
      const pt = x.pt ?? 0;
      if (pt <= 0) continue;
      const key = `${meet.label}|${event}|${x.a.i}`;
      if (pt > (best.get(key)?.pt ?? 0)) best.set(key, { pt, team: club(x.a.t?.n) });
    }
  }
  const totals = new Map<string, number>();
  for (const { pt, team } of best.values()) if (team !== 'Unattached') totals.set(team, (totals.get(team) ?? 0) + pt);

  const order = Object.values(MEETS).map((m) => m.label);
  const rows = [...field.values()]
    .sort((a, b) => order.indexOf(a.meet) - order.indexOf(b.meet) || FIELD.indexOf(a.event) - FIELD.indexOf(b.event) || a.gender.localeCompare(b.gender))
    .map((f) => {
      const mult = f.meet === 'Champs' ? 2 : 1;
      const k = f.scorers.length;
      const marks = f.scorers.map((x) => meters(x.m ?? '')).filter((x): x is number => x !== null);
      const last = k ? f.scorers.reduce((a, b) => ((a.pt ?? 0) <= (b.pt ?? 0) ? a : b)) : null;
      return {
        meet: f.meet,
        date: Object.values(MEETS).find((m) => m.label === f.meet)!.date,
        event: f.event,
        gender: f.gender,
        entrants: f.entrants,
        scorers: k,
        shortestScoringMark: marks.length ? Math.min(...marks) : null,
        // Finishing right behind the last scorer
        place: k < 8 ? k + 1 : null,
        points: k < 8 ? POINTS[k] * mult : 0,
        // If the event was full, squeezing into 8th instead (bumps that club down)
        pointsIfEighth: k < 8 ? POINTS[k] * mult : POINTS[7] * mult,
        bumped: k >= 8 && last ? { team: club(last.a.t?.n), points: last.pt ?? 0 } : null,
      };
    });

  const sum = (key: 'points' | 'pointsIfEighth', g?: string) => rows.filter((r) => !g || r.gender === g).reduce((s, r) => s + r[key], 0);
  const standings = (key: 'points' | 'pointsIfEighth') => {
    const t = new Map(totals);
    if (key === 'pointsIfEighth') for (const r of rows) if (r.bumped && r.bumped.team !== 'Unattached') t.set(r.bumped.team, (t.get(r.bumped.team) ?? 0) - r.bumped.points);
    t.set('Manhattan TC', (t.get('Manhattan TC') ?? 0) + sum(key));
    return [...t.entries()].sort((a, b) => b[1] - a[1]).map(([team, points]) => ({ team, points }));
  };

  const out = {
    season: '2025–26',
    scoring: { regular: POINTS, champs: POINTS.map((p) => p * 2) },
    clubsScoring: totals.size,
    actual: [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([team, points]) => ({ team, points })),
    mtcActual: totals.get('Manhattan TC') ?? 0,
    projected: { last: standings('points'), eighth: standings('pointsIfEighth') },
    mtcFieldPoints: {
      last: { men: sum('points', 'M'), women: sum('points', 'W'), total: sum('points') },
      eighth: { men: sum('pointsIfEighth', 'M'), women: sum('pointsIfEighth', 'W'), total: sum('pointsIfEighth') },
    },
    events: rows,
  };
  writeFileSync('content/nyrr/night-at-the-races-2025-26.json', JSON.stringify(out, null, 2) + '\n');
  const rank = (l: { team: string }[]) => l.findIndex((x) => x.team === 'Manhattan TC') + 1;
  console.log('MTC field points', out.mtcFieldPoints, 'rank', rank(out.projected.last), rank(out.projected.eighth), 'of', out.projected.last.length);
})();
