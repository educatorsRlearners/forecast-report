import type { ScoreRangeDistribution } from "../api/scores";
import { studentsIn } from "../api/scores";
import { StatusChip } from "./StatusChip";

/** Anonymous counts per score range. The student's own score range is marked with text, never colour alone. */
export function ScoreRangeCounts({ distribution }: { distribution: ScoreRangeDistribution }) {
  const total = distribution.scoreRanges.reduce((n, r) => n + r.count, 0) + distribution.noScore;
  const share = (n: number) => (total === 0 ? 0 : Math.round((n / total) * 100));
  const own = "yourScoreRange" in distribution;
  return (
    <ul className="score-range-counts">
      {distribution.scoreRanges.map((r) => (
        <li key={r.label} className="score-range-row">
          <span className="score-range-label">{r.label}</span>
          <span className="score-range-count">{`${studentsIn(r.count)} in ${r.label}`}</span>
          <span className="score-range-bar" aria-hidden={true} style={{ width: `${share(r.count)}%` }} />
          {own && distribution.yourScoreRange === r.label && <StatusChip tone="accent" label="Your score range" />}
        </li>
      ))}
      <li className="score-range-row">
        <span className="score-range-label">No score yet</span>
        <span className="score-range-count">{studentsIn(distribution.noScore)}</span>
        <span className="score-range-bar" aria-hidden={true} style={{ width: `${share(distribution.noScore)}%` }} />
        {own && distribution.yourScoreRange === null && <StatusChip tone="accent" label="You are here" />}
      </li>
    </ul>
  );
}
