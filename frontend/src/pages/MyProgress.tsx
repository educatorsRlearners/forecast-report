import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../auth/AuthContext";
import { ScoreRangeCounts } from "../components/ScoreRangeCounts";
import { PageHeading } from "../components/PageHeading";
import { WeekSelect } from "../components/WeekSelect";
import { defaultWeek, getScoreRangeDistribution, getBootstrap, getProgress } from "../api/scores";
import type { ProgressBreakdown, StudentProgress } from "../api/scores";
import { Link } from "../router";
import { ROUTES } from "../routes";
import { Loading } from "./Messages";

const NOT_RECORDED = "Not recorded";

const fmt = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));

function BreakdownTable({ title, view }: { title: string; view: ProgressBreakdown }) {
  return (
    // A scrollable region must be focusable so keyboard users can scroll it.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <div className="table-scroll" tabIndex={0} role="region" aria-label={`${title} breakdown`}>
    <table className="breakdown">
      <caption>{title}</caption>
      <thead>
        <tr>
          <th scope="col">Criterion</th>
          <th scope="col">Earned</th>
          <th scope="col">Possible</th>
          <th scope="col">Weight</th>
          <th scope="col">Weight used</th>
          <th scope="col">Adds</th>
        </tr>
      </thead>
      <tbody>
        {view.parts.map((p) => (
          <tr key={p.key}>
            <th scope="row">{p.label}</th>
            {p.missing ? (
              <td colSpan={2}>{NOT_RECORDED}</td>
            ) : (
              <>
                <td>{fmt(p.earned)}</td>
                <td>{fmt(p.possible)}</td>
              </>
            )}
            <td>{p.weight}%</td>
            <td>{p.missing ? "0%" : `${p.effectiveWeight}%`}</td>
            <td>{p.points}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row" colSpan={5}>
            {view.score === null ? "Score" : `Score${view.scoreRange ? `, in the ${view.scoreRange.label} score range` : ""}`}
          </th>
          <td>{view.score === null ? "No score yet" : view.score}</td>
        </tr>
      </tfoot>
    </table>
    </div>
  );
}

function Summary({ progress }: { progress: StudentProgress }) {
  const { scoreRange, gap, movement, week } = progress;
  if (!scoreRange) {
    return (
      <section aria-labelledby="score-range-heading" className="card stack">
        <h2 id="score-range-heading">Your score range as of week {week}</h2>
        <p className="big-score-range">No score yet</p>
        <p className="text-note">No work has been recorded for you up to week {week}.</p>
      </section>
    );
  }
  return (
    <section aria-labelledby="score-range-heading" className="card stack">
      <h2 id="score-range-heading">Your score range as of week {week}</h2>
      <p className="big-score-range">{scoreRange.label}</p>
      {gap && (
        <p>
          {gap.points} points to {gap.nextScoreRange}
        </p>
      )}
      {movement && <p>Movement since last week: {movement}</p>}
    </section>
  );
}

/** The end-of-term score range forecast as text, with its caption, or the reason there is none yet. */
function Forecast({ progress }: { progress: StudentProgress }) {
  const { forecast, week } = progress;
  return (
    <section aria-labelledby="forecast-heading" className="card stack">
      <h2 id="forecast-heading">{forecast.state === "final" ? "Your final score range" : "Where you may finish this term"}</h2>
      {forecast.label ? (
        <p className="forecast-range">{forecast.label}</p>
      ) : (
        <p>{forecast.message}</p>
      )}
      {forecast.state === "available" && <p className="text-note">As of week {week}</p>}
      {forecast.caption && <p className="text-note">{forecast.caption}</p>}
    </section>
  );
}

export function MyProgress() {
  const { me } = useAuth();
  const classId = me?.classIds[0] ?? "";
  const studentId = me?.studentId ?? "";
  const bootstrap = useQuery({
    queryKey: ["bootstrap", classId],
    queryFn: ({ signal }) => getBootstrap(classId, signal),
    enabled: classId !== "",
    retry: false,
    staleTime: 60_000,
  });
  const [chosen, setChosen] = useState<number | null>(null);
  const week = chosen ?? defaultWeek(bootstrap.data);
  const ready = bootstrap.data !== undefined;

  const progress = useQuery({
    queryKey: ["progress", classId, studentId, week],
    queryFn: ({ signal }) => getProgress(classId, studentId, week, signal),
    enabled: ready,
    retry: false,
  });
  const distribution = useQuery({
    queryKey: ["distribution", classId, week],
    queryFn: ({ signal }) => getScoreRangeDistribution(classId, week, signal),
    enabled: ready,
    retry: false,
  });

  const failed = bootstrap.isError || progress.isError || distribution.isError;
  const retry = () => {
    void bootstrap.refetch();
    void progress.refetch();
    void distribution.refetch();
  };

  return (
    <div className="stack">
      <PageHeading title="My progress" />
      <p>
        Signed in as <strong>{me?.displayName}</strong>
      </p>
      <WeekSelect id="week" value={week} onChange={setChosen} />
      {failed ? (
        <div role="alert" className="stack">
          <p>Your progress could not be loaded. Check your connection and try again.</p>
          <p>
            <button type="button" className="btn btn-secondary" onClick={retry}>
              Try again
            </button>
          </p>
        </div>
      ) : (
        <>
          {progress.data ? (
            <>
              <Summary progress={progress.data} />
              <Forecast progress={progress.data} />
            </>
          ) : (
            <Loading />
          )}
          {progress.data && (
            <details className="breakdown-box">
              <summary>How your score range is worked out</summary>
              <div className="stack">
                <BreakdownTable title={`Week ${progress.data.week}`} view={progress.data.breakdown.week} />
                <BreakdownTable title={`Term to date, weeks 1 to ${progress.data.week}`} view={progress.data.breakdown.termToDate} />
                <p className="text-note">
                  Criteria with no entry are left out and the other weights are scaled up to total 100, so a missing
                  entry is never counted as zero.
                </p>
              </div>
            </details>
          )}
          <section aria-labelledby="dist-heading" className="stack">
            <h2 id="dist-heading">Your class as of week {week}</h2>
            {distribution.data ? (
              <ScoreRangeCounts distribution={distribution.data} />
            ) : (
              <Loading />
            )}
            <p className="text-note">Counts only. No names, scores, or score ranges of other students are shown.</p>
          </section>
        </>
      )}
      <nav aria-label="My pages" className="stack">
        <ul className="link-list">
          <li>
            <Link to={ROUTES.studentCommitments}>My commitments</Link>
          </li>
          <li>
            <Link to={ROUTES.studentWeek}>My week</Link>
          </li>
          <li>
            <Link to={ROUTES.studentResources}>Resources</Link>
          </li>
          <li>
            <Link to={ROUTES.studentFocus}>My focus</Link>
          </li>
          <li>
            <Link to={ROUTES.studentGuide}>Guide</Link>
          </li>
        </ul>
      </nav>
    </div>
  );
}
