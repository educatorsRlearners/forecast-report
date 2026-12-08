import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Undo2, X } from "lucide-react";
import { ApiError } from "../api/client";
import {
  decideBaseline,
  getChangeLog,
  getLoginOptions,
  getPending,
  getSettings,
  getWeeklyUpdates,
  listClasses,
  reverseWeeklyUpdate,
} from "../api/commitments";
import type { ChangeLogEntry, PendingBaseline } from "../api/commitments";
import { PageHeading } from "../components/PageHeading";
import { ScrollRegion } from "../components/ScrollRegion";
import { StatusChip } from "../components/StatusChip";
import { StudentLink } from "../components/StudentLink";
import { ROUTES } from "../routes";
import { WEEKS } from "../api/scores";
import { MAX_MESSAGE } from "../commitments/form";
import { activitiesText, otherClassesText, valueLines, weekText } from "../commitments/labels";
import { BAND_LABEL, hoursText, typeLabel } from "../commitments/types";
import type { ActivityType } from "../commitments/types";
import { Loading } from "./Messages";

/** The instructor's class picker. Returns the chosen class id and the control to show. */
export function useClassPicker() {
  const classes = useQuery({ queryKey: ["classes"], queryFn: listClasses });
  const [chosen, setChosen] = useState<string | null>(null);
  const classId = chosen ?? classes.data?.[0]?.id ?? "";
  const picker =
    classes.data && classes.data.length > 1 ? (
      <div className="field">
        <label htmlFor="class-picker">Class</label>
        <select id="class-picker" className="input" value={classId} onChange={(e) => setChosen(e.target.value)}>
          {classes.data.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
    ) : null;
  return { classId, picker, loading: classes.isPending, failed: classes.isError };
}

function BandChip({ item }: { item: PendingBaseline }) {
  const label = BAND_LABEL[item.workload_band];
  return <StatusChip tone={item.flagged ? "accent" : "neutral"} label={`${label}: ${hoursText(item.weekly_total)} hours a week`} />;
}

function PendingCard({
  item,
  classId,
  types,
  classTime,
  onDecided,
}: {
  item: PendingBaseline;
  classId: string;
  types: ActivityType[];
  classTime: number | null;
  onDecided: (message: string) => void;
}) {
  const queryClient = useQueryClient();
  const [message, setMessage] = useState("");
  const [week, setWeek] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [weekError, setWeekError] = useState<string | null>(null);
  const b = item.baseline;

  const decide = useMutation({
    mutationFn: (decision: "approved" | "rejected") =>
      decideBaseline(classId, b.id ?? "", {
        decision,
        effectiveFromWeek: decision === "approved" && week.trim() !== "" ? Number(week) : null,
        message: message.trim() === "" ? null : message,
      }),
    onSuccess: (result, decision) => {
      setError(null);
      setWeekError(null);
      void queryClient.invalidateQueries({ queryKey: ["pending", classId] });
      void queryClient.invalidateQueries({ queryKey: ["change-log", classId] });
      onDecided(
        decision === "approved"
          ? `Approved ${item.display_name}'s commitments${result.effective_from_week ? `, counting from week ${result.effective_from_week}` : ""}.`
          : `Rejected ${item.display_name}'s commitments.`,
      );
    },
    onError: (e, decision) => {
      const message = e instanceof ApiError ? e.message : "The decision could not be saved. Try again.";
      if (e instanceof ApiError && e.status === 422 && decision === "approved") {
        setWeekError(message);
        setError(null);
      } else {
        setError(message);
      }
    },
  });

  const tooLong = message.length > MAX_MESSAGE;
  const weekBad = week.trim() !== "" && (!Number.isInteger(Number(week)) || Number(week) < 1 || Number(week) > WEEKS.length);
  const weekMessage = weekBad ? `Enter a whole week from 1 to ${WEEKS.length}.` : weekError;
  const blocked = tooLong || weekBad;
  const headingId = `pending-${b.id}`;

  const submit = (event: FormEvent) => event.preventDefault();

  return (
    <article className="card stack" aria-labelledby={headingId}>
      <h3 id={headingId} className="card-title">
        <StudentLink studentId={item.student_id} name={item.display_name} classId={classId} back={ROUTES.instructorApprovals} />
      </h3>
      <p>
        <BandChip item={item} />
      </p>
      <table className="table">
        <caption>Hours a week by section</caption>
        <tbody>
          <tr><th scope="row">Class time, this class</th><td>{hoursText(classTime)}</td></tr>
          <tr><th scope="row">Study, this class</th><td>{hoursText(b.study_this_hours)}</td></tr>
          <tr><th scope="row">Study, other classes</th><td>{hoursText(b.study_other_hours)}</td></tr>
          <tr><th scope="row">Work</th><td>{hoursText(b.work_hours)}</td></tr>
          <tr><th scope="row">Child care</th><td>{hoursText(b.childcare_hours)}</td></tr>
          <tr><th scope="row">Elder care</th><td>{hoursText(b.eldercare_hours)}</td></tr>
          <tr><th scope="row">Weekly total</th><td>{hoursText(item.weekly_total)}</td></tr>
        </tbody>
      </table>
      <div>
        <h4>Activities</h4>
        {(b.activities ?? []).length === 0 ? (
          <p className="text-note">None.</p>
        ) : (
          <ul>
            {(b.activities ?? []).map((a, i) => (
              <li key={i}>
                {typeLabel(types, a.type)}: {hoursText(a.hours)} hours
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <h4>Other classes</h4>
        {(b.other_classes ?? []).length === 0 ? (
          <p className="text-note">None.</p>
        ) : (
          <ul>
            {(b.other_classes ?? []).map((c, i) => (
              <li key={i}>
                {c.name}: {hoursText(c.credits)} credits, {hoursText(c.class_time)} hours of class time
              </li>
            ))}
          </ul>
        )}
      </div>

      <form onSubmit={submit} noValidate className="stack" aria-label={`Decision for ${item.display_name}`}>
        <div className="field">
          <label htmlFor={`${headingId}-week`}>Counts from week (leave empty for the current week)</label>
          <input
            id={`${headingId}-week`}
            className="input"
            type="number"
            min={1}
            max={WEEKS.length}
            step={1}
            value={week}
            onChange={(e) => {
              setWeek(e.target.value);
              setWeekError(null);
            }}
            aria-invalid={weekMessage ? true : undefined}
            aria-describedby={`${headingId}-week-note${weekMessage ? ` ${headingId}-week-error` : ""}`}
          />
          <p id={`${headingId}-week-note`} className="text-note">
            Weeks run from 1 to {WEEKS.length}.
          </p>
          {weekMessage && (
            <p id={`${headingId}-week-error`} className="field-error">
              {weekMessage}
            </p>
          )}
        </div>
        <div className="field">
          <label htmlFor={`${headingId}-message`}>Message to the student (optional)</label>
          <textarea
            id={`${headingId}-message`}
            className="input"
            rows={3}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            aria-invalid={tooLong || undefined}
            aria-describedby={`${headingId}-count`}
          />
          <p id={`${headingId}-count`} className={tooLong ? "field-error" : "text-note"}>
            {message.length} of {MAX_MESSAGE} characters{tooLong ? ". Shorten the message to send it." : "."}
          </p>
        </div>
        {error && (
          <p role="alert" className="field-error">
            {error}
          </p>
        )}
        <div className="button-row">
          <button type="button" className="btn btn-primary" disabled={blocked || decide.isPending} onClick={() => decide.mutate("approved")}>
            <Check size={16} aria-hidden={true} />
            Approve {item.display_name}
          </button>
          <button type="button" className="btn btn-secondary" disabled={blocked || decide.isPending} onClick={() => decide.mutate("rejected")}>
            <X size={16} aria-hidden={true} />
            Reject {item.display_name}
          </button>
        </div>
      </form>
    </article>
  );
}

// Only commitment changes are listed here; notes, referrals and the My focus switch have their own screens.
const ACTION_LABEL: Partial<Record<ChangeLogEntry["action"], string>> = {
  "baseline.submit": "Submitted a baseline",
  "baseline.approve": "Approved a baseline",
  "baseline.reject": "Rejected a baseline",
  "weekly.set": "Changed a week",
  "weekly.reverse": "Reversed a weekly change",
  "note.add": "Note added",
  "note.goal_met": "Goal marked met",
};

function Lines({ lines }: { lines: string[] }) {
  if (lines.length === 0) return <>None</>;
  return (
    <ul className="plain-list">
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}

function ChangeLog({ classId, types }: { classId: string; types: ActivityType[] }) {
  const [student, setStudent] = useState("");
  const options = useQuery({ queryKey: ["login-options"], queryFn: getLoginOptions });
  const log = useQuery({ queryKey: ["change-log", classId, student], queryFn: () => getChangeLog(classId, student || undefined), enabled: classId !== "" });
  const entries = log.data?.filter((e) => e.action in ACTION_LABEL);
  const students = options.data?.classes.find((c) => c.id === classId)?.students ?? [];
  const nameOf = (id: string) => students.find((s) => s.id === id)?.display_name ?? id;

  return (
    <section aria-labelledby="log-title" className="stack">
      <h2 id="log-title">Change log</h2>
      <div className="field">
        <label htmlFor="log-student">Show changes for</label>
        <select id="log-student" className="input" value={student} onChange={(e) => setStudent(e.target.value)}>
          <option value="">Every student</option>
          {students.map((s) => (
            <option key={s.id} value={s.id}>
              {s.display_name}
            </option>
          ))}
        </select>
      </div>
      {log.isPending && <p>Loading the change log.</p>}
      {log.isError && <p role="alert">The change log could not be loaded.</p>}
      {entries && entries.length === 0 && <p>No changes yet.</p>}
      {entries && entries.length > 0 && (
        <ScrollRegion label="Change log">
        <table className="table">
          <caption>Every submission, decision, message, weekly change and reversal, newest first</caption>
          <thead>
            <tr>
              <th scope="col">Time</th>
              <th scope="col">Who</th>
              <th scope="col">What</th>
              <th scope="col">Student</th>
              <th scope="col">Week</th>
              <th scope="col">Before</th>
              <th scope="col">After</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr key={entry.id}>
                <td>{entry.at.replace("T", " ").slice(0, 16)}</td>
                <td>
                  {nameOf(entry.actor_id)}
                  {entry.actor_role ? ` (${entry.actor_role})` : ""}
                </td>
                <td>{ACTION_LABEL[entry.action]}</td>
                <td>{nameOf(entry.student_id)}</td>
                <td>{weekText(entry.week_id)}</td>
                <td><Lines lines={valueLines(entry.old_values, types)} /></td>
                <td><Lines lines={valueLines(entry.new_values, types)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        </ScrollRegion>
      )}
    </section>
  );
}

function ConfirmReverse({ label, pending, onConfirm, onCancel }: { label: string; pending: boolean; onConfirm: () => void; onCancel: () => void }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  return (
    <div className="button-row" role="group" aria-label={`Confirm reversing ${label}`}>
      <button ref={first} type="button" className="btn btn-primary" disabled={pending} onClick={onConfirm}>
        <Undo2 size={16} aria-hidden={true} />
        Yes, reverse {label}
      </button>
      <button type="button" className="btn btn-secondary" onClick={onCancel}>
        Keep {label}
      </button>
    </div>
  );
}

function WeeklyUpdates({ classId, types, onDone }: { classId: string; types: ActivityType[]; onDone: (message: string) => void }) {
  const queryClient = useQueryClient();
  const updates = useQuery({ queryKey: ["weekly-updates", classId], queryFn: () => getWeeklyUpdates(classId) });
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // After "Keep" (or a failed reverse) the confirmation goes away; focus returns to that row's Reverse button.
  const refocus = useRef<string | null>(null);
  useEffect(() => {
    if (refocus.current && confirming === null) {
      document.getElementById(`reverse-${refocus.current}`)?.focus();
      refocus.current = null;
    }
  }, [confirming]);
  const reverse = useMutation({
    mutationFn: ({ id }: { id: string; label: string }) => reverseWeeklyUpdate(classId, id),
    onSuccess: (_result, { label }) => {
      setConfirming(null);
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ["weekly-updates", classId] });
      void queryClient.invalidateQueries({ queryKey: ["change-log", classId] });
      onDone(`Reversed ${label}. That week is back to the approved baseline.`);
    },
    onError: (e, { id }) => {
      setConfirming(null);
      refocus.current = id;
      setError(e instanceof ApiError ? e.message : "The change could not be reversed. Try again.");
    },
  });
  const live = (updates.data ?? []).filter((u) => !u.update.reversed_at);
  return (
    <section aria-labelledby="weekly-title" className="stack">
      <h2 id="weekly-title" tabIndex={-1} className="focus-target">
        Weekly changes
      </h2>
      {updates.isPending && <p>Loading weekly changes.</p>}
      {updates.data && live.length === 0 && <p>No weekly changes to review.</p>}
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      {live.length > 0 && (
        <ScrollRegion label="Weekly changes">
          <table className="table">
            <caption>Weekly changes students made. Reversing one puts that week back to the approved baseline.</caption>
            <thead>
              <tr>
                <th scope="col">Student</th>
                <th scope="col">Week</th>
                <th scope="col">Work</th>
                <th scope="col">Child care</th>
                <th scope="col">Elder care</th>
                <th scope="col">Activities</th>
                <th scope="col">Other classes</th>
                <th scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              {live.map((u) => {
                const id = u.update.id ?? "";
                const label = `${u.display_name}'s week ${u.update.week_number}`;
                return (
                  <tr key={id}>
                    <td>
                      <StudentLink studentId={u.student_id} name={u.display_name} classId={classId} back={ROUTES.instructorApprovals} />
                    </td>
                    <td>{u.update.week_number}</td>
                    <td>{hoursText(u.update.work_hours)}</td>
                    <td>{hoursText(u.update.childcare_hours)}</td>
                    <td>{hoursText(u.update.eldercare_hours)}</td>
                    <td>{activitiesText(u.update.activities, types)}</td>
                    <td>{otherClassesText(u.update.other_classes)}</td>
                    <td>
                      {confirming === id ? (
                        <ConfirmReverse label={label} pending={reverse.isPending} onConfirm={() => reverse.mutate({ id, label })} onCancel={() => {
                          setConfirming(null);
                          refocus.current = id;
                        }}
                        />
                      ) : (
                        <button id={`reverse-${id}`} type="button" className="btn btn-secondary" onClick={() => setConfirming(id)}>
                          <Undo2 size={16} aria-hidden={true} />
                          Reverse {label}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollRegion>
      )}
    </section>
  );
}

export function Approvals() {
  const { classId, picker, loading, failed } = useClassPicker();
  const pending = useQuery({ queryKey: ["pending", classId], queryFn: () => getPending(classId), enabled: classId !== "" });
  const settings = useQuery({ queryKey: ["commitment-settings", classId], queryFn: () => getSettings(classId), enabled: classId !== "" });
  const [announcement, setAnnouncement] = useState("");
  const [focusTarget, setFocusTarget] = useState<{ id: string; n: number } | null>(null);

  // After a card or row goes away, focus moves to the heading of its section so keyboard users keep their place.
  useEffect(() => {
    if (focusTarget) document.getElementById(focusTarget.id)?.focus();
  }, [focusTarget]);

  const done = (target: string) => (message: string) => {
    setAnnouncement(message);
    setFocusTarget((previous) => ({ id: target, n: (previous?.n ?? 0) + 1 }));
  };

  if (loading) return <Loading />;
  return (
    <div className="stack">
      <PageHeading title="Approvals" />
      <p role="status" className="status-line">
        {announcement}
      </p>
      {failed && <p role="alert">Your classes could not be loaded.</p>}
      {picker}
      <section aria-labelledby="queue-title" className="stack">
        <h2 id="queue-title" tabIndex={-1} className="focus-target">
          Waiting for a decision
        </h2>
        {pending.isPending && classId !== "" && <p>Loading the queue.</p>}
        {pending.isError && <p role="alert">The queue could not be loaded.</p>}
        {pending.data && pending.data.length === 0 && <p>Nothing is waiting for a decision.</p>}
        {pending.data?.map((item) => (
          <PendingCard
            key={item.baseline.id}
            item={item}
            classId={classId}
            types={settings.data?.activity_types ?? []}
            classTime={settings.data?.class_time ?? null}
            onDecided={done("queue-title")}
          />
        ))}
      </section>
      {classId !== "" && <WeeklyUpdates classId={classId} types={settings.data?.activity_types ?? []} onDone={done("weekly-title")} />}
      {classId !== "" && <ChangeLog classId={classId} types={settings.data?.activity_types ?? []} />}
    </div>
  );
}
