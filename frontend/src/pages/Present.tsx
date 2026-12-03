import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../auth/AuthContext";
import { BandCounts } from "../components/BandCounts";
import { PageHeading } from "../components/PageHeading";
import { defaultWeek, getBandDistribution, getBootstrap, WEEKS } from "../api/scores";
import { useRouter } from "../router";
import { ROUTES } from "../routes";
import { Loading } from "./Messages";

const TYPING = new Set(["INPUT", "TEXTAREA", "SELECT"]);

/** Present mode: the anonymous band counts for one week, in large type. Nothing else. */
export function Present() {
  const { me } = useAuth();
  const { navigate, search } = useRouter();
  const classId = new URLSearchParams(search).get("class") ?? me?.classIds[0] ?? "";
  const bootstrap = useQuery({
    queryKey: ["bootstrap", classId],
    queryFn: ({ signal }) => getBootstrap(classId, signal),
    enabled: classId !== "",
    retry: false,
    staleTime: 60_000,
  });
  const [chosen, setChosen] = useState<number | null>(null);
  const week = chosen ?? defaultWeek(bootstrap.data);
  const distribution = useQuery({
    queryKey: ["distribution", classId, week],
    queryFn: ({ signal }) => getBandDistribution(classId, week, signal),
    enabled: bootstrap.data !== undefined,
    retry: false,
  });

  const last = WEEKS[WEEKS.length - 1];
  const leave = () => navigate(ROUTES.instructor);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (TYPING.has(target.tagName) || target.isContentEditable)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "ArrowLeft") setChosen(Math.max(1, week - 1));
      else if (event.key === "ArrowRight") setChosen(Math.min(last, week + 1));
      else if (event.key === "Escape" || event.key.toLowerCase() === "p") navigate(ROUTES.instructor);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [week, last, navigate]);

  const failed = bootstrap.isError || distribution.isError;
  return (
    <div className="present stack">
      <PageHeading title={`Class bands as of week ${week}`} />
      {bootstrap.data && <p className="present-class">{bootstrap.data.klass.name}</p>}
      {failed ? (
        <div role="alert">
          <p>The class bands could not be loaded.</p>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              void bootstrap.refetch();
              void distribution.refetch();
            }}
          >
            Try again
          </button>
        </div>
      ) : distribution.data ? (
        <BandCounts distribution={distribution.data} large />
      ) : (
        <Loading />
      )}
      <p className="present-controls">
        <button type="button" className="btn btn-secondary" disabled={week <= 1} onClick={() => setChosen(week - 1)}>
          Earlier week
        </button>
        <button type="button" className="btn btn-secondary" disabled={week >= last} onClick={() => setChosen(week + 1)}>
          Later week
        </button>
        <button type="button" className="btn btn-secondary" onClick={leave}>
          Leave Present mode
        </button>
      </p>
      <p className="text-note">Left and right arrow keys change the week. P or Esc leaves Present mode.</p>
    </div>
  );
}
