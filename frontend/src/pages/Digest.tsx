import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { LevelChip } from "../components/LevelChip";
import { PageHeading } from "../components/PageHeading";
import { StatusChip } from "../components/StatusChip";
import { WeekSelect } from "../components/WeekSelect";
import { defaultWeek, getBootstrap } from "../api/scores";
import { getDigest } from "../api/support";
import type { DigestGroup, DigestRow } from "../api/support";
import { Link, useRouter } from "../router";
import { ROUTES, supportPath } from "../routes";
import { DataTable } from "../ui";
import type { Column } from "../ui";
import { useAuth } from "../auth/AuthContext";
import { Loading } from "./Messages";

function columnsFor(group: DigestGroup): Column<DigestRow>[] {
  return [
    { id: "name", header: "Student", isRowHeader: true, cell: (r) => r.displayName },
    { id: "level", header: "Support level", cell: (r) => <LevelChip level={r.level ?? null} /> },
    { id: "focus", header: "Focus area", cell: (r) => r.focusArea?.label ?? "No focus area" },
    {
      id: "status",
      header: "Status",
      cell: (r) => (
        <>
          <StatusChip tone={r.status === "back_on_track" ? "accent" : "neutral"} label={r.statusLabel} />
          {r.progressNote && <p className="progress-note">{r.progressNote}</p>}
        </>
      ),
    },
    { id: "notes", header: "Notes", cell: (r) => r.notes },
    { id: "referrals", header: "Referrals", cell: (r) => r.referrals },
    {
      id: "report",
      header: "Support report",
      cell: (r) => (
        <Link
          aria-label={`Support report for ${r.displayName}`}
          to={supportPath(r.studentId, { classId: group.classId, week: group.week, back: `${ROUTES.instructorDigest}?week=${group.week}` })}
        >
          Support report
        </Link>
      ),
    },
    {
      id: "open",
      header: "Class view",
      cell: (r) => (
        <Link
          aria-label={`Students at ${r.level?.label ?? "this level"} (from the row for ${r.displayName}, ${group.className})`}
          to={`${ROUTES.instructorClass}?class=${encodeURIComponent(group.classId)}&week=${group.week}&level=${r.level?.key ?? ""}`}>
          {`Students at ${r.level?.label ?? "this level"}`}
        </Link>
      ),
    },
  ];
}

export function Digest() {
  const { me } = useAuth();
  const bootstrap = useQuery({
    queryKey: ["bootstrap", me?.classIds[0]],
    queryFn: ({ signal }) => getBootstrap(me?.classIds[0] ?? "", signal),
    enabled: (me?.classIds.length ?? 0) > 0,
    retry: false,
    staleTime: 60_000,
  });
  const asked = Number(new URLSearchParams(useRouter().search).get("week"));
  const [chosen, setChosen] = useState<number | null>(asked >= 1 && asked <= 16 ? asked : null);
  const week = chosen ?? (bootstrap.data ? defaultWeek(bootstrap.data) : null);
  const digest = useQuery({
    queryKey: ["digest", week],
    queryFn: ({ signal }) => getDigest(week as number, signal),
    enabled: week !== null,
    retry: false,
  });

  return (
    <div className="stack">
      <PageHeading title="Digest" />
      <p className="text-note">Who needs a check-in this week, compared with the week before. Private to you.</p>
      {week !== null && <WeekSelect id="digest-week" value={week} onChange={setChosen} />}
      {digest.isError ? (
        <div role="alert">
          <p>The digest could not be loaded.</p>
          <button type="button" className="btn btn-secondary" onClick={() => void digest.refetch()}>
            Try again
          </button>
        </div>
      ) : digest.data ? (
        digest.data.groups.map((g) => (
          <section key={g.classId} aria-labelledby={`digest-${g.classId}`} className="stack">
            <h2 id={`digest-${g.classId}`}>{g.className}</h2>
            <p>{g.header}</p>
            {g.rows.length === 0 ? (
              <p>{g.message}</p>
            ) : (
              <DataTable caption={`${g.className}, week ${g.week}: students to check in with`} columns={columnsFor(g)} rows={g.rows}
                getRowId={(r) => r.studentId} emptyText={g.message ?? ""} />
            )}
          </section>
        ))
      ) : (
        <Loading />
      )}
    </div>
  );
}
