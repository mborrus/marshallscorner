// Night at the Races: how many club points field events were worth last season
// Data: content/nyrr/night-at-the-races-2025-26.json (scripts/nyrr_research/nar_field_events.ts)

import fs from 'fs';
import path from 'path';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ordinal } from '@/lib/nyrr/format';
import styles from '../page.module.css';

export const metadata: Metadata = {
  title: 'Night at the Races: Field Events',
  description: 'How many points Manhattan Track Club could score at NYRR Night at the Races by entering every field event.',
};

type Standing = { team: string; points: number };
type EventRow = {
  meet: string;
  date: string;
  event: string;
  gender: 'M' | 'W';
  entrants: number;
  scorers: number;
  shortestScoringMark: number | null;
  place: number | null;
  points: number;
  pointsIfEighth: number;
};
type Data = {
  season: string;
  scoring: { regular: number[]; champs: number[] };
  clubsScoring: number;
  actual: Standing[];
  mtcActual: number;
  projected: { last: Standing[]; eighth: Standing[] };
  mtcFieldPoints: Record<'last' | 'eighth', { men: number; women: number; total: number }>;
  events: EventRow[];
};

const MTC = 'Manhattan TC';
const data: Data = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), 'content', 'nyrr', 'night-at-the-races-2025-26.json'), 'utf8')
);

const range = (a: number, b: number) => (a === b ? `${a}` : `${a}–${b}`);
const dateLabel = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

function Cell({ row }: { row?: EventRow }) {
  if (!row) return <td colSpan={3} className={styles.muted}>not held</td>;
  return (
    <>
      <td className={styles.num}>{row.scorers}</td>
      <td className={styles.num}>{row.shortestScoringMark !== null ? `${row.shortestScoringMark.toFixed(2)}m` : 'nobody'}</td>
      <td className={`${styles.num} ${row.points >= 8 ? styles.win : ''}`}>
        {row.points ? `${row.points} (${ordinal(row.place!)})` : row.pointsIfEighth ? `0–${row.pointsIfEighth}` : '0'}
      </td>
    </>
  );
}

export default function NightAtTheRacesPage() {
  const { last, eighth } = data.mtcFieldPoints;
  const table = data.projected.last;
  const rank = table.findIndex((t) => t.team === MTC) + 1;
  const rankIfEighth = data.projected.eighth.findIndex((t) => t.team === MTC) + 1;
  const top = table.slice(0, Math.max(8, rank));
  const champsPoints = data.events.filter((e) => e.meet === 'Champs').reduce((s, e) => s + e.points, 0);

  // One row per meet and event, men and women side by side
  const groups = new Map<string, { meet: string; date: string; event: string; M?: EventRow; W?: EventRow }>();
  for (const e of data.events) {
    const key = `${e.meet}|${e.event}`;
    if (!groups.has(key)) groups.set(key, { meet: e.meet, date: e.date, event: e.event });
    groups.get(key)![e.gender] = e;
  }

  return (
    <div className={styles.page}>
      <div className={styles.titleBlock}>
        <p className={styles.kicker}>NYRR Night at the Races · {data.season}</p>
        <h1>The field-event gap</h1>
        <p>
          Night at the Races scores the top 8 club athletes in every event: {data.scoring.regular.join('-')}, and
          double at Champs ({data.scoring.champs.join('-')}). Field events draw tiny fields, so a club that just
          shows up and gets a legal mark picks up points nobody else is fighting for. What if {MTC} had put one man
          and one woman in every field event last season and finished last among the scorers?
        </p>
      </div>

      <div className={styles.cards}>
        <div className={`${styles.card} win98-box`}>
          <p className={styles.cardLabel}>Final place</p>
          <p className={styles.bigNumber}>{ordinal(rank)}</p>
          <p className={styles.muted}>of {table.length} clubs{rankIfEighth !== rank ? ` (${ordinal(rankIfEighth)} if squeezing into 8th)` : ''}</p>
        </div>
        <div className={`${styles.card} win98-box`}>
          <p className={styles.cardLabel}>Points</p>
          <p className={styles.bigNumber}>{last.total}</p>
          <p className={styles.muted}>
            {eighth.total !== last.total ? `Up to ${eighth.total} squeezing into 8th where full. ` : ''}MTC actually scored{' '}
            {data.mtcActual}.
          </p>
        </div>
        <div className={`${styles.card} win98-box`}>
          <p className={styles.cardLabel}>Women / Men</p>
          <p className={styles.bigNumber}>
            {last.women} <span className={styles.unit}>/ {last.men}</span>
          </p>
          <p className={styles.muted}>
            {eighth.men !== last.men ? `Men up to ${eighth.men}. ` : ''}
            {champsPoints} of the points come at Champs.
          </p>
        </div>
      </div>

      <section className={styles.section}>
        <h2>Season standings with MTC in every field event</h2>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Place</th>
                <th>Club</th>
                <th className={styles.num}>Points</th>
              </tr>
            </thead>
            <tbody>
              {top.map((t, i) => (
                <tr key={t.team} className={t.team === MTC ? styles.highlightRow : ''}>
                  <td>{i + 1}</td>
                  <td>{t.team === MTC ? `${MTC} (field events only)` : t.team}</td>
                  <td className={styles.num}>{t.team === MTC ? range(last.total, eighth.total) : t.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={styles.muted}>
          Every other club&apos;s total is what it actually scored, running events included. MTC&apos;s is field
          events only; anything the runners score is extra.
        </p>
      </section>

      <section className={styles.section}>
        <h2>Event by event</h2>
        <p>
          &ldquo;Scored&rdquo; is how many athletes got points last season. &ldquo;Shortest&rdquo; is the weakest
          mark that still scored. &ldquo;MTC&rdquo; is what finishing right behind the last scorer was worth; where 8
          already scored, it&apos;s 0, or 1 point (2 at Champs) if you beat the 8th.
        </p>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th rowSpan={2}>Meet</th>
                <th rowSpan={2}>Event</th>
                <th colSpan={3}>Men</th>
                <th colSpan={3}>Women</th>
              </tr>
              <tr>
                <th className={styles.num}>Scored</th>
                <th className={styles.num}>Shortest</th>
                <th className={styles.num}>MTC</th>
                <th className={styles.num}>Scored</th>
                <th className={styles.num}>Shortest</th>
                <th className={styles.num}>MTC</th>
              </tr>
            </thead>
            <tbody>
              {[...groups.values()].map((g) => (
                <tr key={`${g.meet}|${g.event}`}>
                  <td>
                    {g.meet} <span className={styles.muted}>{dateLabel(g.date)}</span>
                  </td>
                  <td>{g.event}</td>
                  <Cell row={g.M} />
                  <Cell row={g.W} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <details className={`${styles.division} win98-box`}>
        <summary>Caveats and how this was put together</summary>
        <div className={styles.method}>
          <p>
            Points come from the official per-athlete points in the Armory&apos;s live results
            (armorytrack.live) for all six meets. Club totals are the sum of those points. They haven&apos;t been checked
            against an official team table. Spellings of the same club are merged.
          </p>
          <p>
            It assumes every other club enters exactly as it did last season. Fields can grow: one club brought five
            long jumpers to meet #5 and took the top four spots. You need a legal mark: fouling out, or missing the
            opening height in the high jump, scores nothing. It counts one athlete per event; a second would add
            more wherever fewer than 8 scored.
          </p>
          <p>
            At meet #3, unattached athletes were given points, so they took scoring spots. At the other meets they
            weren&apos;t. Long jump was held at meets #1, #3, #5 and Champs; shot put at #2, #3, #4 and Champs;
            weight throw at #3, #4 and Champs; high jump at #1 and Champs.
          </p>
        </div>
      </details>

      <p className={styles.muted}>
        <Link href="/nyrr">&larr; NYRR team standings</Link> · Source:{' '}
        <a href="https://armorytrack.live/meets/54921/events/individual/2175133">armorytrack.live</a>
      </p>
    </div>
  );
}
