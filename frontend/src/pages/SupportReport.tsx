import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "../api/client";
import { addNote, getSupportReport, markGoalMet } from "../api/support";
import type { ReportNote, SupportReport as Report } from "../api/support";
import { useAuth } from "../auth/AuthContext";
import { LevelChip, LevelLegend, LevelLegendLink, WorkloadChip } from "../components/LevelChip";
import { PageHeading } from "../components/PageHeading";
import { FocusToggle } from "../components/FocusToggle";
import { ReferralPanel } from "../components/ReferralPanel";
import { Link, useRouter } from "../router";
import { ROUTES } from "../routes";
import { DataTable, Dialog } from "../ui";
import type { Column } from "../ui";
import { Loading } from "./Messages";

const CAPTION = "These factors are rules applied to this class's data, not a prediction about the student. Use them to start a conversation.";
const GOAL_MAX = 140;
const BODY_MAX = 1000;

type Factor = Report["factors"][number];
type History = Report["history"][number];
type Hours = Report["context"]["categories"][number];

const dateOf = (iso: string) => iso.slice(0, 10);
const timeOf = (iso: string) => iso.replace("T", " ").slice(0, 16);
const hours = (value: number) => `${value} h`;
/** "1 weeks" reads "1 week": a count of exactly 1 drops the trailing "s" of the unit's first word. */
const countUnit = (value: number, unit: string) => (value === 1 ? unit.replace(/^(\S+)s\b/, "$1") : unit);
const withUnit = (value: number, unit: string) => (unit === "%" ? `${value}%` : `${value} ${countUnit(value, unit)}`);
const valueText = (f: Factor) => (f.value === null || f.value === undefined ? "Not reported" : withUnit(f.value, f.unit));
const recentText = (f: Factor) => f.recent.map((r) => `Week ${r.week}: ${r.value === null || r.value === undefined ? "no entry" : withUnit(r.value, f.unit)}`).join("; ");

const FACTOR_COLUMNS: Column<Factor>[] = [
  {
    id: "factor",
    header: "Factor",
    isRowHeader: true,
    cell: (f) => (
      <>
        {f.label} <small>({f.opposite})</small>
      </>
    ),
  },
  { id: "band", header: "Band", cell: (f) => <WorkloadChip band={f.band} hours={null} /> },
  { id: "value", header: "Value", cell: valueText },
  { id: "baseline", header: "Class baseline", cell: (f) => f.baseline },
  { id: "recent", header: "Last 6 weeks", cell: recentText },
];

const HISTORY_COLUMNS: Column<History>[] = [
  { id: "week", header: "Week", isRowHeader: true, cell: (h) => `Week ${h.week}` },
  { id: "level", header: "Support level", cell: (h) => <LevelChip level={h.level ?? null} /> },
  { id: "focus", header: "Focus area", cell: (h) => h.focusArea ?? "none" },
];

const HOURS_COLUMNS: Column<Hours>[] = [
  { id: "category", header: "Category", isRowHeader: true, cell: (r) => r.label },
  { id: "hours", header: "Hours", cell: (r) => hours(r.hours) },
];

function Context({ context }: { context: Report["context"] }) {
  const plan = context.studyPlan;
  return (
    <section aria-labelledby="context-heading" className="stack">
      <h2 id="context-heading">Context</h2>
      {context.schedule && (
        <p>
          Schedule: {context.schedule.credits} credits this term ({context.schedule.courses.map((c) => `${c.name}, ${c.credits}`).join("; ")}).
        </p>
      )}
      {context.reported ? (
        <>
          <DataTable
            caption={`Weekly hours by category, ${hours(context.totalHours ?? 0)} in all`}
            columns={HOURS_COLUMNS}
            rows={context.categories}
            getRowId={(r) => r.key}
            emptyText="No hours reported."
          />
          <p>
            Activities:{" "}
            {context.activities.length === 0 ? "none reported." : context.activities.map((a) => `${a.label}, ${hours(a.hours)}`).join("; ")}
          </p>
          <p>
            Other classes:{" "}
            {context.otherClasses.length === 0
              ? "none reported."
              : context.otherClasses.map((c) => `${c.name}, ${c.credits} credits, ${hours(c.class_time)} of class`).join("; ")}
          </p>
          <p>
            Study plan:{" "}
            {plan
              ? `this class ${hours(plan.thisHours)}${plan.thisMinimum != null ? ` (minimum ${hours(plan.thisMinimum)})` : ""}; other classes ${hours(plan.otherHours)}${plan.otherMinimum != null ? ` (minimum ${hours(plan.otherMinimum)})` : ""}.`
              : "not reported."}
          </p>
        </>
      ) : (
        <>
          <p>Weekly hours: not reported. This student has no approved baseline for this week.</p>
          <p>Activities: none reported. Other classes: none reported. Study plan: not reported.</p>
        </>
      )}
      <p>
        Messages from the instructor:{" "}
        {context.messages.length === 0 ? "none." : context.messages.map((m) => `“${m.body}”`).join(" ")}
      </p>
    </section>
  );
}

interface NoteFormProps {
  classId: string;
  studentId: string;
  isOpen: boolean;
  onClose: () => void;
  onSaved: (note: ReportNote) => void;
}

function NoteDialog({ classId, studentId, isOpen, onClose, onSaved }: NoteFormProps) {
  const [body, setBody] = useState("");
  const [goal, setGoal] = useState("");
  const [errors, setErrors] = useState<{ body?: string; goal?: string }>({});
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const goalRef = useRef<HTMLInputElement>(null);

  // The dialog opens with focus on its container; move it to the first field, a frame later so it is not undone.
  // Move it only if nothing inside the dialog has focus yet, so a control already reached keeps it.
  useEffect(() => {
    if (!isOpen) return;
    const frame = requestAnimationFrame(() => {
      const dialog = bodyRef.current?.closest('[role="dialog"]');
      if (document.activeElement === dialog || !dialog?.contains(document.activeElement)) bodyRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [isOpen]);

  // Closing without saving (Cancel, Escape, backdrop) discards the draft and its errors (issue 218).
  const discard = () => {
    setBody("");
    setGoal("");
    setErrors({});
    onClose();
  };

  const focusFirst = (next: { body?: string; goal?: string }) => (next.body ? bodyRef : goalRef).current?.focus();

  const save = useMutation({
    mutationFn: () => addNote(classId, studentId, { body: body.trim(), goalAgreed: goal.trim() === "" ? undefined : goal.trim() }),
    onSuccess: (note) => {
      setBody("");
      setGoal("");
      setErrors({});
      onSaved(note);
    },
    onError: (err) => {
      const fields = err instanceof ApiError ? err.fields : {};
      const message = err instanceof ApiError ? err.message : "The note could not be saved.";
      const next = "goalAgreed" in fields ? { goal: message } : { body: message };
      setErrors(next);
      focusFirst(next);
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    // Check both fields, so a student of two mistakes sees both messages.
    const next: { body?: string; goal?: string } = {};
    if (body.trim() === "") next.body = "Write what was discussed before you save.";
    else if (body.trim().length > BODY_MAX) next.body = `The note can have at most ${BODY_MAX} characters.`;
    if (goal.trim().length > GOAL_MAX) next.goal = `The goal can have at most ${GOAL_MAX} characters.`;
    setErrors(next);
    if (next.body || next.goal) focusFirst(next);
    else save.mutate();
  };

  return (
    <Dialog
      title="Add a note"
      isOpen={isOpen}
      onOpenChange={(open) => !open && discard()}
      actions={
        <>
          <button type="button" className="btn btn-secondary" onClick={discard}>
            Cancel
          </button>
          <button type="submit" form="note-form" className="btn btn-primary" disabled={save.isPending}>
            Save
          </button>
        </>
      }
    >
      <form id="note-form" className="stack" onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="note-body">What was discussed and what support was offered</label>
          <textarea
            id="note-body"
            ref={bodyRef}
            className="input"
            rows={5}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            aria-invalid={errors.body ? true : undefined}
            aria-describedby={errors.body ? "note-body-error" : undefined}
          />
          {errors.body && (
            <p id="note-body-error" role="alert" className="field-error">
              {errors.body}
            </p>
          )}
        </div>
        <div className="field">
          <label htmlFor="note-goal">Goal agreed (optional)</label>
          <input
            id="note-goal"
            ref={goalRef}
            className="input"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            aria-invalid={errors.goal ? true : undefined}
            aria-describedby={errors.goal ? "note-goal-error note-goal-count" : "note-goal-count"}
          />
          <span id="note-goal-count">
            {goal.length} of {GOAL_MAX} characters
          </span>
          {errors.goal && (
            <p id="note-goal-error" role="alert" className="field-error">
              {errors.goal}
            </p>
          )}
        </div>
      </form>
    </Dialog>
  );
}

function NoteItem({ note, canMark, onMark, error }: { note: ReportNote; canMark: boolean; onMark: () => void; error: string | null }) {
  return (
    <article className="card stack" aria-labelledby={`note-${note.id}-heading`}>
      <h3 id={`note-${note.id}-heading`} tabIndex={-1}>
        {note.authorName} ({note.authorRole}), {timeOf(note.createdAt)}
      </h3>
      <p>{note.body}</p>
      {note.goalAgreed && (
        <>
          <p>Goal agreed: {note.goalAgreed}</p>
          <p>{note.goalMetAt ? `Goal met on ${dateOf(note.goalMetAt)}` : "Goal not yet met"}</p>
          {!note.goalMetAt && canMark && (
            <p>
              <button type="button" className="btn btn-secondary" onClick={onMark}>
                Mark goal met
              </button>
            </p>
          )}
          {error && (
            <p role="alert" className="field-error">
              {error}
            </p>
          )}
        </>
      )}
    </article>
  );
}

export function SupportReport({ studentId }: { studentId: string }) {
  const { me } = useAuth();
  const { search } = useRouter();
  const params = new URLSearchParams(search);
  const classId = params.get("class") ?? me?.classIds[0] ?? "";
  const asked = Number(params.get("week"));
  const week = asked >= 1 && asked <= 16 ? asked : null;
  const back = params.get("back");
  const backTo = back && back.startsWith("/app/") ? back : `${ROUTES.instructorClass}?class=${encodeURIComponent(classId)}`;
  const queryClient = useQueryClient();
  const key = ["supportReport", classId, studentId, week];
  const report = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => getSupportReport(classId, studentId, week, signal),
    enabled: classId !== "",
    retry: false,
  });
  const [dialogOpen, setDialogOpen] = useState(false);
  const [focusNote, setFocusNote] = useState<string | null>(null);
  const [markError, setMarkError] = useState<{ id: string; message: string } | null>(null);

  const mark = useMutation({
    mutationFn: (noteId: string) => markGoalMet(classId, studentId, noteId),
    onSuccess: (note) => {
      setMarkError(null);
      queryClient.setQueryData<Report>(key, (old) => old && { ...old, notes: old.notes.map((n) => (n.id === note.id ? note : n)) });
      setFocusNote(note.id);
    },
    onError: (err, noteId) => setMarkError({ id: noteId, message: err instanceof ApiError ? err.message : "The goal could not be marked as met." }),
  });

  useEffect(() => {
    if (focusNote === null || dialogOpen) return;
    const timer = window.setTimeout(() => {
      document.getElementById(`note-${focusNote}-heading`)?.focus();
      setFocusNote(null);
    }, 50);
    return () => window.clearTimeout(timer);
  }, [focusNote, dialogOpen, report.data]);

  const data = report.data;
  const title = data ? `Support report: ${data.displayName}` : "Support report";
  const forbidden = report.error instanceof ApiError && report.error.kind === "forbidden";

  return (
    <div className="stack">
      <p>
        <Link to={backTo}>Back</Link>
      </p>
      <PageHeading title={title} />
      {forbidden ? (
        <p>This page is for instructors.</p>
      ) : report.isError ? (
        <div role="alert">
          <p>The support report could not be loaded.</p>
          <button type="button" className="btn btn-secondary" onClick={() => void report.refetch()}>
            Try again
          </button>
        </div>
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <section aria-labelledby="summary-heading" className="stack">
            <h2 id="summary-heading">Summary, week {data.week}</h2>
            <p>
              Support level: <LevelChip level={data.level ?? null} focusable />
            </p>
            <LevelLegendLink />
            <p>Focus area: {data.focusText}</p>
            {data.focusArea && <p>Goal: {data.focusArea.goal}</p>}
            {data.moveUp && <p>What would move it up a level: {data.moveUp}</p>}
            <p>Forecast range: {data.forecast.label ?? data.forecast.message ?? "Not enough data yet"}</p>
            <FocusToggle classId={classId} />
          </section>

          <section aria-labelledby="factors-heading" className="stack">
            <h2 id="factors-heading">Factors</h2>
            <DataTable caption={`Factors for ${data.displayName}, week ${data.week}`} columns={FACTOR_COLUMNS} rows={data.factors} getRowId={(f) => f.key} emptyText="No factors are switched on." />
            <ul className="plain-list">
              {data.legend.map((l) => (
                <li key={l.key}>
                  <strong>{l.label}:</strong> {l.text}
                </li>
              ))}
            </ul>
          </section>

          <Context context={data.context} />

          <section aria-labelledby="history-heading" className="stack">
            <h2 id="history-heading">History</h2>
            <DataTable caption="Support level and focus area, week by week" columns={HISTORY_COLUMNS} rows={data.history} getRowId={(h) => String(h.week)} emptyText="No weeks yet." />
          </section>

          <section aria-labelledby="notes-heading" className="stack">
            <h2 id="notes-heading">Notes</h2>
            <p className="text-note">Private to you. Notes are never shown to the student.</p>
            <p>
              <button type="button" className="btn btn-primary" onClick={() => setDialogOpen(true)}>
                Add a note
              </button>
            </p>
            {data.notes.length === 0 ? (
              <p>No notes yet.</p>
            ) : (
              data.notes.map((n) => (
                <NoteItem
                  key={n.id}
                  note={n}
                  canMark={n.authorName === me?.displayName}
                  onMark={() => mark.mutate(n.id)}
                  error={markError?.id === n.id ? markError.message : null}
                />
              ))
            )}
          </section>

          <ReferralPanel classId={classId} studentId={studentId} />

          <LevelLegend />

          <p className="text-note">{CAPTION}</p>

          <NoteDialog
            classId={classId}
            studentId={studentId}
            isOpen={dialogOpen}
            onClose={() => setDialogOpen(false)}
            onSaved={(note) => {
              queryClient.setQueryData<Report>(key, (old) => old && { ...old, notes: [note, ...old.notes] });
              setFocusNote(note.id);
              setDialogOpen(false);
            }}
          />
        </>
      )}
    </div>
  );
}
