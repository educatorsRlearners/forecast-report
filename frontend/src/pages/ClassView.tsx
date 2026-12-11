import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../auth/AuthContext";
import { ScoreRangeCounts } from "../components/ScoreRangeCounts";
import { LevelChip, LevelLegend, LEVEL_LEGEND, WorkloadChip, WorkloadLegend } from "../components/LevelChip";
import { PageHeading } from "../components/PageHeading";
import { StudentLink } from "../components/StudentLink";
import { WeekSelect } from "../components/WeekSelect";
import { defaultWeek, getScoreRangeDistribution, getBootstrap, getClasses } from "../api/scores";
import { getClassView } from "../api/support";
import type { ClassViewRow } from "../api/support";
import { useRouter } from "../router";
import { ROUTES } from "../routes";
import { DataTable } from "../ui";
import type { Column, SortState } from "../ui";
import { Loading } from "./Messages";

const NO_FOCUS = "No focus area";
const APPROVAL_LABELS: Record<ClassViewRow["approval"], string> = {
  approved: "Approved",
  pending: "Pending",
  rejected: "Rejected",
  none: "No baseline",
};
const LEVEL_ORDER = LEVEL_LEGEND.map((l) => l.level.key as string);

type Compare = (a: ClassViewRow, b: ClassViewRow) => number;
// Missing values sort last in either direction (the caller flips only present values).
const num = (a: number | null | undefined, b: number | null | undefined, dir: number) =>
  a == null && b == null ? 0 : a == null ? 1 : b == null ? -1 : (a - b) * dir;

const COMPARE: Record<string, (dir: number) => Compare> = {
  name: (dir) => (a, b) => a.displayName.localeCompare(b.displayName) * dir,
  score: (dir) => (a, b) => num(a.score, b.score, dir),
  scoreRange: (dir) => (a, b) => num(a.scoreRange?.lower, b.scoreRange?.lower, dir),
  level: (dir) => (a, b) => num(a.level ? LEVEL_ORDER.indexOf(a.level.key) : null, b.level ? LEVEL_ORDER.indexOf(b.level.key) : null, dir),
  workload: (dir) => (a, b) => num(a.workload.hours, b.workload.hours, dir),
};

function sortRows(rows: ClassViewRow[], sort: SortState): ClassViewRow[] {
  const dir = sort.direction === "ascending" ? 1 : -1;
  const compare = COMPARE[sort.columnId](dir);
  return [...rows].sort((a, b) => compare(a, b) || a.displayName.localeCompare(b.displayName));
}

const backTo = (classId: string, week: number) => `${ROUTES.instructorClass}?class=${encodeURIComponent(classId)}&week=${week}`;

const columnsFor = (classId: string, week: number): Column<ClassViewRow>[] => [
  { id: "name", header: "Student", isRowHeader: true, sortable: true, cell: (r) => <StudentLink studentId={r.studentId} name={r.displayName} classId={classId} week={week} back={backTo(classId, week)} /> },
  { id: "score", header: "Score", sortable: true, cell: (r) => (r.score === null || r.score === undefined ? "No score yet" : r.score.toFixed(1)) },
  { id: "scoreRange", header: "Score range", sortable: true, className: "score-range-column", cell: (r) => r.scoreRange?.label ?? "No score yet" },
  // A no-break space keeps "score range" on one line when the movement text wraps ("same / score range").
  { id: "movement", header: "Movement", cell: (r) => <span className="movement-text">{r.movement?.replace(/score range/g, "score\u00a0range") ?? "None"}</span> },
  { id: "forecast", header: "Forecast", cell: (r) => r.forecast.label ?? r.forecast.message ?? "None" },
  { id: "level", header: "Support level", sortable: true, cell: (r) => <LevelChip level={r.level ?? null} /> },
  { id: "focus", header: "Focus area", cell: (r) => r.focusArea?.label ?? NO_FOCUS },
  { id: "workload", header: "Weekly hours", sortable: true, cell: (r) => <WorkloadChip band={r.workload.band} hours={r.workload.hours} tooltip /> },
  { id: "approval", header: "Baseline", cell: (r) => APPROVAL_LABELS[r.approval] },
];

/** The class and week for a page: `?class=` and `?week=`, else the first class and the latest complete week. */
export function useClassWeek() {
  const { me } = useAuth();
  const { search } = useRouter();
  const params = new URLSearchParams(search);
  const classId = params.get("class") ?? me?.classIds[0] ?? "";
  const bootstrap = useQuery({
    queryKey: ["bootstrap", classId],
    queryFn: ({ signal }) => getBootstrap(classId, signal),
    enabled: classId !== "",
    retry: false,
    staleTime: 60_000,
  });
  const asked = Number(params.get("week"));
  const week = asked >= 1 && asked <= 16 ? asked : bootstrap.data ? defaultWeek(bootstrap.data) : null;
  return { classId, week, params, ready: week !== null };
}

function FilterSelect({ id, label, value, options, onChange }: { id: string; label: string; value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">All</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </div>
  );
}

export function ClassView() {
  const { navigate } = useRouter();
  const { classId, week, params, ready } = useClassWeek();
  const classes = useQuery({ queryKey: ["classes"], queryFn: ({ signal }) => getClasses(signal), retry: false });
  const view = useQuery({
    queryKey: ["classView", classId, week],
    queryFn: ({ signal }) => getClassView(classId, week as number, signal),
    enabled: ready && classId !== "",
    retry: false,
  });
  const distribution = useQuery({
    queryKey: ["distribution", classId, week],
    queryFn: ({ signal }) => getScoreRangeDistribution(classId, week as number, signal),
    enabled: ready && classId !== "",
    retry: false,
  });
  const [sort, setSort] = useState<SortState>({ columnId: "name", direction: "ascending" });
  const levelParam = LEVEL_LEGEND.find((l) => l.level.key === params.get("level"))?.level.label ?? "";
  const [scoreRange, setScoreRange] = useState("");
  const [level, setLevel] = useState(levelParam);
  const [focus, setFocus] = useState("");

  const go = (next: { class?: string; week?: number }) =>
    navigate(`${ROUTES.instructorClass}?class=${encodeURIComponent(next.class ?? classId)}&week=${next.week ?? week}`, { replace: true });
  const toggleSort = (columnId: string) =>
    setSort((s) => ({ columnId, direction: s.columnId === columnId && s.direction === "ascending" ? "descending" : "ascending" }));

  const students = view.data?.students;
  const scoreRanges = useMemo(() => {
    const seen = new Map<string, number>();
    students?.forEach((r) => r.scoreRange && seen.set(r.scoreRange.label, r.scoreRange.lower));
    return [...seen.entries()].sort((a, b) => a[1] - b[1]).map(([label]) => label);
  }, [students]);
  const focusAreas = useMemo(() => {
    const labels = new Set<string>();
    students?.forEach((r) => r.focusArea && labels.add(r.focusArea.label));
    return [...[...labels].sort(), NO_FOCUS];
  }, [students]);

  const rows = useMemo(() => {
    const kept = (students ?? []).filter(
      (r) =>
        (scoreRange === "" || r.scoreRange?.label === scoreRange) &&
        (level === "" || r.level?.label === level) &&
        (focus === "" || (focus === NO_FOCUS ? r.focusArea == null : r.focusArea?.label === focus)),
    );
    return sortRows(kept, sort);
  }, [students, scoreRange, level, focus, sort]);

  const active = [scoreRange && `Score range ${scoreRange}`, level && `Support level ${level}`, focus && `Focus area ${focus}`].filter(Boolean);
  const emptyText = active.length > 0 ? `No students match: ${active.join(", ")}.` : "No students in this class this week.";
  const className = classes.data?.find((c) => c.id === classId)?.name ?? classId;

  return (
    <div className="stack">
      <PageHeading title="Class view" />
      <p className="text-note">
        Private to you. Scores are rules applied to this class&apos;s data, not a prediction about a student.
      </p>
      <div className="filter-row">
        <div className="field">
          <label htmlFor="class-pick">Class</label>
          <select id="class-pick" className="input" value={classId} onChange={(e) => go({ class: e.target.value })}>
            {(classes.data ?? [{ id: classId, name: classId }]).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        {week !== null && <WeekSelect id="week-pick" value={week} onChange={(w) => go({ week: w })} />}
        <FilterSelect id="filter-score-range" label="Score range" value={scoreRange} options={scoreRanges} onChange={setScoreRange} />
        <FilterSelect id="filter-level" label="Support level" value={level} options={LEVEL_LEGEND.map((l) => l.level.label)} onChange={setLevel} />
        <FilterSelect id="filter-focus" label="Focus area" value={focus} options={focusAreas} onChange={setFocus} />
      </div>
      <section aria-labelledby="distribution-heading" className="stack">
        <h2 id="distribution-heading">Score distribution{week !== null ? `, week ${week}` : ""}</h2>
        {distribution.isError ? (
          <p role="alert">The score distribution could not be loaded.</p>
        ) : distribution.data ? (
          <ScoreRangeCounts distribution={distribution.data} />
        ) : (
          <Loading />
        )}
      </section>
      {view.isError ? (
        <div role="alert">
          <p>The class view could not be loaded.</p>
          <button type="button" className="btn btn-secondary" onClick={() => void view.refetch()}>
            Try again
          </button>
        </div>
      ) : view.data ? (
        <DataTable
          caption={`${className}, week ${view.data.week}: every student`}
          columns={columnsFor(classId, view.data.week)}
          rows={rows}
          getRowId={(r) => r.studentId}
          emptyText={emptyText}
          sort={sort}
          onSort={toggleSort}
        />
      ) : (
        <Loading />
      )}
      <LevelLegend />
      <WorkloadLegend />
    </div>
  );
}
