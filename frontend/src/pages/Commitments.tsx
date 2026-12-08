import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Send } from "lucide-react";
import { ApiError } from "../api/client";
import { getCommitments, getSettings, saveBaseline } from "../api/commitments";
import type { Baseline, CommitmentSettings, Commitments as MyCommitments } from "../api/commitments";
import { useAuth } from "../auth/AuthContext";
import { PageHeading } from "../components/PageHeading";
import { StatusChip } from "../components/StatusChip";
import { HoursFields, NumberField } from "../commitments/HoursFields";
import { baselineAsSource, formFrom, minimums, otherClassesFromSchedule, plannedTotal, toBaselineInput, validate, withStudyFloor } from "../commitments/form";
import type { FormErrors, FormState } from "../commitments/form";
import { hoursText } from "../commitments/types";
import { Link } from "../router";
import { ROUTES } from "../routes";
import { Loading } from "./Messages";

export const GUIDE_STUDY_LINK = "/app/guide#study-time";
export const NOT_READY_MESSAGE = "Not ready yet. Your instructor has not set this class's credits and class time.";

export function useOwnClass() {
  const { me } = useAuth();
  return { classId: me?.classIds[0] ?? "", studentId: me?.studentId ?? "" };
}

function StatusBlock({ baseline }: { baseline: Baseline | null | undefined }) {
  if (!baseline) return <p>You have not entered your commitments yet.</p>;
  const decided = baseline.status === "approved" || baseline.status === "rejected";
  return (
    <section aria-labelledby="status-title" className="card stack">
      <h2 id="status-title" className="card-title">
        Your latest submission
      </h2>
      {baseline.status === "pending" && <StatusChip tone="neutral" label="Pending approval" />}
      {baseline.status === "approved" && <StatusChip tone="accent" label={`Approved from week ${baseline.effective_from_week}`} />}
      {baseline.status === "rejected" && <StatusChip tone="outline" label="Not approved" />}
      {baseline.status === "pending" && <p>Your instructor has not decided yet. Nothing here counts until they do.</p>}
      {decided && baseline.message && (
        <div>
          <h3 className="card-kicker">Message from your instructor</h3>
          <p>{baseline.message}</p>
        </div>
      )}
      {baseline.status === "rejected" && <p>You can send a new version below.</p>}
    </section>
  );
}

export function Commitments() {
  const { classId, studentId } = useOwnClass();
  const settings = useQuery({ queryKey: ["commitment-settings", classId], queryFn: () => getSettings(classId) });
  const commitments = useQuery({ queryKey: ["commitments", classId, studentId], queryFn: () => getCommitments(classId, studentId) });

  if (settings.isPending || commitments.isPending) return <Loading />;
  if (settings.isError || commitments.isError || !settings.data || !commitments.data) {
    return (
      <div className="stack">
        <PageHeading title="My commitments" />
        <p role="alert">Your commitments could not be loaded. Check your connection and try again.</p>
      </div>
    );
  }
  if (!settings.data.ready) {
    return (
      <div className="stack">
        <PageHeading title="My commitments" />
        <p role="status">{NOT_READY_MESSAGE}</p>
      </div>
    );
  }
  return <CommitmentsForm classId={classId} studentId={studentId} config={settings.data} latest={commitments.data.baseline ?? null} schedule={commitments.data.schedule ?? null} />;
}

type Schedule = MyCommitments["schedule"];

/** Says up front that study time is expected for every class, with the student's own credits. */
function StudyExpectation({ config, schedule }: { config: CommitmentSettings; schedule: Schedule }) {
  const ratio = config.study_ratio;
  return (
    <div className="stack" data-testid="study-expectation">
      <p>
        <strong>You are expected to study for all of your classes, not only this one.</strong> Plan about {hoursText(ratio)} hours of study a
        week outside class for each credit you take.
      </p>
      {schedule && (
        <p>
          This term you are registered for {hoursText(schedule.credits)} credits ({schedule.courses.map((c) => `${c.name}, ${hoursText(c.credits)}`).join("; ")}).
          That is at least {hoursText(ratio * schedule.credits)} hours of study a week across all of them.
        </p>
      )}
    </div>
  );
}

function CommitmentsForm({
  classId,
  studentId,
  config,
  latest,
  schedule,
}: {
  classId: string;
  studentId: string;
  config: CommitmentSettings;
  latest: Baseline | null;
  schedule: Schedule;
}) {
  const queryClient = useQueryClient();
  // The form starts from the latest submission and is the student's own copy from then on.
  // A scheduled student's other classes are the registrar's, so they start from the schedule, not from an old entry.
  const registrarClasses = otherClassesFromSchedule(schedule);
  const [state, setState] = useState<FormState>(() => {
    const start = formFrom(latest ? baselineAsSource(latest) : null);
    return withStudyFloor(registrarClasses ? { ...start, otherClasses: registrarClasses } : start, config);
  });
  const [shown, setShown] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const formRef = useRef<HTMLFormElement>(null);
  // Bumped after every Send, so focus lands on the first invalid field or the result message, not on <body>.
  const [attention, setAttention] = useState(0);
  useEffect(() => {
    if (attention === 0) return;
    const target = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-send-result]');
    target?.focus();
    target?.scrollIntoView?.({ block: "center" });
  }, [attention]);

  const save = useMutation({
    mutationFn: (form: FormState) => saveBaseline(classId, studentId, toBaselineInput(form)),
    onSuccess: (data) => {
      queryClient.setQueryData(["commitments", classId, studentId], data);
      setServerError(null);
      setAttention((n) => n + 1);
    },
    onError: (error) => {
      setServerError(error instanceof ApiError ? error.message : "Your commitments could not be saved. Try again.");
      setAttention((n) => n + 1);
    },
  });

  // A change to the other classes can raise the minimum; lift the study hours to match.
  // Typing is not interrupted: otherwise the lift runs on blur.
  const onHoursChange = (next: FormState) =>
    setState((prev) => (minimums(next, config).otherClasses > minimums(prev, config).otherClasses ? withStudyFloor(next, config) : next));

  const errors: FormErrors = useMemo(() => validate(state, config, true), [state, config]);

  const mins = minimums(state, config);
  const total = plannedTotal(state, config.class_time ?? 0);
  const usedTypes = (latest?.activities ?? []).map((a) => a.type);
  const showErrors = shown;

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setShown(true);
    if (Object.keys(errors).length > 0) {
      setAttention((n) => n + 1);
      return;
    }
    save.mutate(state);
  };

  return (
    <div className="stack">
      <PageHeading title="My commitments" />
      <p>
        Tell us what a usual week looks like this term. Your instructor approves it. Until then, nothing here counts. You can
        change a single week later on <Link to={ROUTES.studentWeek}>My week</Link>.
      </p>
      <StatusBlock baseline={latest} />

      <form ref={formRef} onSubmit={onSubmit} noValidate className="stack" aria-label="Semester commitments">
        <HoursFields
          state={state}
          onChange={onHoursChange}
          errors={showErrors ? errors : {}}
          activityTypes={config.activity_types}
          usedTypes={usedTypes}
          registrarClasses={registrarClasses}
        />

        <fieldset className="form-section">
          <legend>Study plan</legend>
          <StudyExpectation config={config} schedule={schedule} />
          <NumberField
            label="Study for this class, hours a week"
            max={120}
            min={mins.thisClass}
            onBlur={() => setState((s) => withStudyFloor(s, config))}
            value={state.studyThis}
            onChange={(studyThis) => setState({ ...state, studyThis })}
            error={showErrors ? errors.studyThis : undefined}
            hint={`Your ${hoursText(config.credits)}-credit class expects at least ${hoursText(mins.thisClass)} hours of study a week outside class. Study means reading, homework, projects and reviewing on your own, apart from the time you spend in class. These are minimums; many students need more.`}
          />
          <NumberField
            label="Study for other classes, hours a week"
            max={120}
            min={mins.otherClasses}
            onBlur={() => setState((s) => withStudyFloor(s, config))}
            value={state.studyOther}
            onChange={(studyOther) => setState({ ...state, studyOther })}
            error={showErrors ? errors.studyOther : undefined}
            hint={
              mins.otherCredits > 0
                ? `Your other classes add up to ${hoursText(mins.otherCredits)} credits, so plan at least ${hoursText(mins.otherClasses)} hours of study outside class for them. These are minimums; many students need more.`
                : state.otherClasses.length === 0
                  ? "You have not added other classes, so there is no minimum here."
                  : "The other classes you added have no credits yet, so there is no minimum here."
            }
          />
          <p className="text-note">
            <a href={GUIDE_STUDY_LINK}>Read the guide on planning study time</a>
          </p>
        </fieldset>

        <p aria-live="polite" className="text-note">
          Your planned week adds up to <strong>{hoursText(total)}</strong> hours, including {hoursText(config.class_time)} hours of class time
          for this class. The limit is 120 hours.
        </p>
        {showErrors && errors.total && (
          <p role="alert" tabIndex={-1} data-send-result="" className="field-error">
            {errors.total}
          </p>
        )}
        {showErrors && Object.keys(errors).length > 0 && !errors.total && (
          <p role="alert" tabIndex={-1} data-send-result="" className="field-error">
            Some answers need fixing. They are marked above.
          </p>
        )}
        {serverError && (
          <p role="alert" tabIndex={-1} data-send-result="" className="field-error">
            {serverError}
          </p>
        )}
        {save.isSuccess && !serverError && <p role="status" tabIndex={-1} data-send-result="">Sent. Your instructor will decide on it.</p>}
        <button type="submit" className="btn btn-primary" disabled={save.isPending}>
          <Send size={16} aria-hidden={true} />
          Send for approval
        </button>
      </form>
    </div>
  );
}
