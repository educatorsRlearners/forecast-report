import type { BandDistribution } from "../api/scores";
import { studentsIn } from "../api/scores";
import { StatusChip } from "./StatusChip";

/** Anonymous counts per band. The student's own band is marked with text, never colour alone. */
export function BandCounts({ distribution, large = false }: { distribution: BandDistribution; large?: boolean }) {
  const total = distribution.bands.reduce((n, b) => n + b.count, 0) + distribution.noScore;
  const share = (n: number) => (total === 0 ? 0 : Math.round((n / total) * 100));
  const own = "yourBand" in distribution;
  return (
    <ul className={large ? "band-counts band-counts-large" : "band-counts"}>
      {distribution.bands.map((b) => (
        <li key={b.label} className="band-row">
          <span className="band-label">{b.label}</span>
          <span className="band-count">{large ? b.count : `${studentsIn(b.count)} in ${b.label}`}</span>
          {!large && <span className="band-bar" aria-hidden={true} style={{ width: `${share(b.count)}%` }} />}
          {own && distribution.yourBand === b.label && <StatusChip tone="accent" label="Your band" />}
        </li>
      ))}
      <li className="band-row">
        <span className="band-label">No score yet</span>
        <span className="band-count">{large ? distribution.noScore : studentsIn(distribution.noScore)}</span>
        {!large && <span className="band-bar" aria-hidden={true} style={{ width: `${share(distribution.noScore)}%` }} />}
        {own && distribution.yourBand === null && <StatusChip tone="accent" label="You are here" />}
      </li>
    </ul>
  );
}
