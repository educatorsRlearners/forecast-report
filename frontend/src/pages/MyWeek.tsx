import { useMemo, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { ApiError } from "../api/client";
import { getCommitments, getSettings, getTimeDistribution, saveWeeklyUpdate } from "../api/commitments";
import type { CommitmentSettings, Commitments, TimeDistribution } from "../api/commitments";
import { PageHeading } from "../components/PageHeading";
import { HoursFields } from "../commitments/HoursFields";
import { formFrom, otherClassesFromSchedule, toWeeklyInput, validate } from "../commitments/form";
import type { OtherClassRow } from "../commitments/form";
import type { FormErrors, FormState } from "../commitments/form";
import { hoursText } from "../commitments/types";
import { Link } from "../router";
import { ROUTES } from "../routes";
import { Loading } from "./Messages";
import { useOwnClass } from "./Commitments";

/** "How my week compares": counts per range as a table. The student's own range is marked in words, not colour. */
export function CompareTable({ data }: { data: TimeDistribution }) {
  return (
    <section aria-labelledby="compare-title" className="stack">
      <h2 id="compare-title">How my week compares</h2>
      <p className="text-note">
        Counts of students in each range for week {data.week}. Nobody is named, and nobody&rsquo;s exact hours are shown.
        {!data.you_reported && " You have no approved commitments for this week, so no range is marked for you."}
      </p>
      {data.categories.map((category) => (
        <table className="table" key={category.key}>
          <caption>{category.label}, hours a week</caption>
          <thead>
            <tr>
              <th scope="col">Range</th>
              <th scope="col">Students</th>
              <th scope="col">You</th>
            </tr>
          </thead>
          <tbody>
            {category.ranges.map((range) => (
              <tr key={range.label}>
                <th scope="row">{range.label}</th>
                <td>{range.count}</td>
                <td>{range.mine ? "Your range" : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
      <p className="text-note">Not reported: {data.not_reported} students have no approved commitments for this week yet.</p>
    </section>
  );
}

type WeekRow = Commitments["byWeek"][number];

function weekSource(row: WeekRow | undefined) {
  if (!row || (row.source !== "baseline" && row.source !== "weekly")) return null;
  return {
    work: row.hours.work ?? 0,
    childcare: row.hours.childcare ?? 0,
    eldercare: row.hours.eldercare ?? 0,
    activities: row.hours.activities ?? [],
    otherClasses: (row.hours.other_classes ?? []).map((c) => ({ name: c.name, credits: c.credits, classTime: c.class_time })),
    studyThis: row.hours.study_this ?? 0,
    studyOther: row.hours.study_other ?? 0,
  };
}

/** The form for one week. It is keyed on what the server holds, so it restarts after a save or a reversal. */
function WeekForm({
  classId,
  studentId,
  week,
  row,
  config,
  registrarClasses,
  onSaved,
}: {
  classId: string;
  studentId: string;
  week: number;
  row: WeekRow | undefined;
  config: CommitmentSettings;
  registrarClasses: OtherClassRow[] | null;
  onSaved: () => void;
}) {
  const queryClient = useQueryClient();
  const source = weekSource(row);
  const [state, setState] = useState<FormState>(() => {
    const start = formFrom(source);
    return registrarClasses ? { ...start, otherClasses: registrarClasses } : start;
  });
  const [shown, setShown] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (form: FormState) => saveWeeklyUpdate(classId, studentId, week, toWeeklyInput(form)),
    onSuccess: (data) => {
      queryClient.setQueryData(["commitments", classId, studentId], data);
      void queryClient.invalidateQueries({ queryKey: ["distribution-time", classId] });
      setServerError(null);
      onSaved();
    },
    onError: (error) => setServerError(error instanceof ApiError ? error.message : "That week could not be saved. Try again."),
  });
  const errors: FormErrors = useMemo(() => validate(state, config, false), [state, config]);

  if (!source) return <p role="status">There are no approved commitments for week {week} yet, so it cannot be changed.</p>;

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setShown(true);
    if (Object.keys(errors).length > 0) return;
    save.mutate(state);
  };

  return (
    <form onSubmit={onSubmit} noValidate className="stack" aria-label="Change one week">
      <p className="text-note" aria-live="polite">
        Week {week} adds up to {hoursText(row?.total)} hours.
      </p>
      <HoursFields
        state={state}
        onChange={setState}
        errors={shown ? errors : {}}
        activityTypes={config.activity_types}
        usedTypes={source.activities.map((a) => a.type)}
        registrarClasses={registrarClasses}
      />
      {shown && errors.total && (
        <p role="alert" className="field-error">
          {errors.total}
        </p>
      )}
      {serverError && (
        <p role="alert" className="field-error">
          {serverError}
        </p>
      )}
      <button type="submit" className="btn btn-primary" disabled={save.isPending}>
        <Check size={16} aria-hidden={true} />
        Save week {week}
      </button>
    </form>
  );
}

export function MyWeek() {
  const { classId, studentId } = useOwnClass();
  const settings = useQuery({ queryKey: ["commitment-settings", classId], queryFn: () => getSettings(classId) });
  const commitments = useQuery({ queryKey: ["commitments", classId, studentId], queryFn: () => getCommitments(classId, studentId) });
  const distribution = useQuery({ queryKey: ["distribution-time", classId], queryFn: () => getTimeDistribution(classId) });
  const [week, setWeek] = useState<number | null>(null);
  const [savedWeek, setSavedWeek] = useState<number | null>(null);

  if (settings.isPending || commitments.isPending) return <Loading />;
  if (settings.isError || commitments.isError || !settings.data || !commitments.data) {
    return (
      <div className="stack">
        <PageHeading title="My week" />
        <p role="alert">Your week could not be loaded. Check your connection and try again.</p>
      </div>
    );
  }

  const editable = commitments.data.editableWeeks;
  const chosen = week ?? editable[editable.length - 1] ?? null;
  const row = commitments.data.byWeek.find((w) => w.week_number === chosen);
  const baseline = commitments.data.baseline;
  return (
    <div className="stack">
      <PageHeading title="My week" />
      {baseline?.status === "pending" && <p role="status">Your commitments are pending approval. Nothing counts until your instructor decides.</p>}
      {baseline?.status === "approved" && baseline.message && <p>Message from your instructor: {baseline.message}</p>}
      <p>
        Your usual week is set on <Link to={ROUTES.studentCommitments}>My commitments</Link>. If one week is different, change it here. It takes
        effect straight away, and only for that week.
      </p>

      {chosen !== null && (
        <div className="stack">
          <div className="field">
            <label htmlFor="week-select">Week to change</label>
            <select id="week-select" className="input" value={chosen} onChange={(e) => {
                setWeek(Number(e.target.value));
                setSavedWeek(null);
              }}
            >
              {editable.map((n) => (
                <option key={n} value={n}>
                  Week {n}
                </option>
              ))}
            </select>
          </div>
          <WeekForm
            key={JSON.stringify([chosen, row?.source, row?.hours])}
            classId={classId}
            studentId={studentId}
            week={chosen}
            row={row}
            config={settings.data}
            registrarClasses={otherClassesFromSchedule(commitments.data.schedule)}
            onSaved={() => setSavedWeek(chosen)}
          />
          {savedWeek === chosen && <p role="status">Saved for week {chosen}.</p>}
        </div>
      )}

      {distribution.isPending && <p>Loading how your week compares.</p>}
      {distribution.isError && <p role="alert">How your week compares could not be loaded.</p>}
      {distribution.data && <CompareTable data={distribution.data} />}
    </div>
  );
}
