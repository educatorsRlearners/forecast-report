import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Save } from "lucide-react";
import { ApiError } from "../api/client";
import { getSettings, patchSettings } from "../api/commitments";
import type { CommitmentSettings } from "../api/commitments";
import { PageHeading } from "../components/PageHeading";
import { NumberField } from "../commitments/HoursFields";
import { Loading } from "./Messages";
import { useClassPicker } from "./Approvals";

interface TypeRow {
  id: string | null;
  label: string;
  hidden: boolean;
}

const FIELD_NAMES = { credits: true, class_time: true, study_ratio: true } as const;

/** The same limits the API enforces, so a bad value is caught before it is sent. */
function check(credits: string, classTime: string): Record<string, string> {
  const errors: Record<string, string> = {};
  const c = Number(credits);
  if (credits.trim() !== "" && (Number.isNaN(c) || c <= 0)) errors.credits = "Credits must be more than 0.";
  else if (c > 10) errors.credits = "Credits can be at most 10.";
  const t = Number(classTime);
  if (classTime.trim() !== "" && (Number.isNaN(t) || t < 0)) errors.class_time = "Class time must be 0 or more.";
  else if (t > 20) errors.class_time = "Class time can be at most 20 hours a week.";
  return errors;
}

const RATIOS = [1, 1.5, 2, 2.5, 3, 3.5, 4];

function SettingsForm({ classId, initial }: { classId: string; initial: CommitmentSettings }) {
  const queryClient = useQueryClient();
  const [credits, setCredits] = useState(() => (initial.credits === null ? "" : String(initial.credits)));
  const [classTime, setClassTime] = useState(() => (initial.class_time === null ? "" : String(initial.class_time)));
  const [ratio, setRatio] = useState(() => String(initial.study_ratio));
  const [types, setTypes] = useState<TypeRow[]>(() => initial.activity_types.map((t) => ({ id: t.id, label: t.label, hidden: t.hidden })));
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  const [blankNames, setBlankNames] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const summaryRef = useRef<HTMLParagraphElement>(null);
  // Bumped whenever a save fails, so focus moves to the first invalid field (or the summary) and into view.
  const [attention, setAttention] = useState(0);
  const needAttention = () => setAttention((n) => n + 1);

  useEffect(() => {
    if (attention === 0) return;
    const target = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? summaryRef.current;
    target?.focus();
    target?.scrollIntoView?.({ block: "center" });
  }, [attention]);

  const save = useMutation({
    mutationFn: () =>
      patchSettings(classId, {
        credits: credits.trim() === "" ? null : Number(credits),
        class_time: classTime.trim() === "" ? null : Number(classTime),
        study_ratio: Number(ratio),
        activity_types: types.map((t) => ({ id: t.id, label: t.label.trim(), hidden: t.hidden })),
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(["commitment-settings", classId], data);
      setTypes(data.activity_types.map((t) => ({ id: t.id, label: t.label, hidden: t.hidden })));
      setError(null);
      setFieldErrors({});
      setBlankNames(false);
      setSaved(true);
    },
    onError: (e) => {
      setSaved(false);
      needAttention();
      if (e instanceof ApiError && e.status === 422 && Object.keys(e.fields).length > 0) {
        // Show each message next to its own field; anything else goes to the summary line.
        const known = Object.fromEntries(Object.entries(e.fields).filter(([key]) => key in FIELD_NAMES));
        setFieldErrors(known);
        setError(Object.keys(known).length === Object.keys(e.fields).length ? "Some settings need fixing. They are marked above." : e.message);
      } else {
        setError(e instanceof ApiError ? e.message : "The settings could not be saved. Try again.");
      }
    },
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const limits = check(credits, classTime);
    setFieldErrors(limits);
    if (Object.keys(limits).length > 0) {
      setError("Some settings need fixing. They are marked above.");
      setSaved(false);
      needAttention();
      return;
    }
    const blank = types.some((t) => t.label.trim() === "");
    setBlankNames(blank);
    if (blank) {
      setError("Every activity type needs a name.");
      setSaved(false);
      needAttention();
      return;
    }
    save.mutate();
  };

  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate className="stack" aria-label="Commitment settings">
        <fieldset className="form-section">
          <legend>This class</legend>
          <NumberField label="Credits" max={10} step={0.5} value={credits} onChange={setCredits} error={fieldErrors.credits} />
          <NumberField label="Class time, hours a week" max={20} value={classTime} onChange={setClassTime} error={fieldErrors.class_time} />
          <div className="field">
            <label htmlFor="ratio">Study hours a week for each credit</label>
            <select id="ratio" className="input" value={ratio} onChange={(e) => setRatio(e.target.value)}>
              {RATIOS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <p className="text-note">The default is 2. The study minimum is this number times the credits.</p>
          </div>
        </fieldset>

        <fieldset className="form-section">
          <legend>Activity types</legend>
          <p className="text-note">A hidden type cannot be chosen for new entries, and it stays on entries students already made.</p>
          {types.map((t, i) => (
            <div className="row-group" key={t.id ?? `new-${i}`} role="group" aria-label={`Activity type ${i + 1}`}>
              <div className="field">
                <label htmlFor={`type-${i}`}>Activity type {i + 1} name</label>
                <input
                  id={`type-${i}`}
                  className="input"
                  type="text"
                  maxLength={40}
                  aria-invalid={blankNames && t.label.trim() === "" ? true : undefined}
                  value={t.label}
                  onChange={(e) => setTypes(types.map((row, j) => (j === i ? { ...row, label: e.target.value } : row)))}
                />
              </div>
              <label className="check">
                <input
                  type="checkbox"
                  checked={t.hidden}
                  onChange={(e) => setTypes(types.map((row, j) => (j === i ? { ...row, hidden: e.target.checked } : row)))}
                />
                Hide {t.label || `type ${i + 1}`}
              </label>
            </div>
          ))}
          <button type="button" className="btn btn-secondary" onClick={() => setTypes([...types, { id: null, label: "", hidden: false }])}>
            <Plus size={16} aria-hidden={true} />
            Add an activity type
          </button>
        </fieldset>

        {error && (
          <p ref={summaryRef} tabIndex={-1} role="alert" className="field-error">
            {error}
          </p>
        )}
        {saved && !error && <p role="status">Saved.</p>}
        <button type="submit" className="btn btn-primary" disabled={save.isPending}>
          <Save size={16} aria-hidden={true} />
          Save settings
        </button>
      </form>
  );
}

export function ClassSettings() {
  const { classId, picker, loading } = useClassPicker();
  const settings = useQuery({ queryKey: ["commitment-settings", classId], queryFn: () => getSettings(classId), enabled: classId !== "" });

  if (loading || (classId !== "" && settings.isPending)) return <Loading />;
  return (
    <div className="stack">
      <PageHeading title="Class settings" />
      {picker}
      <p>Students cannot change these. Until credits and class time are set, students see &ldquo;not ready yet&rdquo; and cannot send commitments.</p>
      {settings.isError && <p role="alert">The settings could not be loaded.</p>}
      {settings.data && <SettingsForm key={classId} classId={classId} initial={settings.data} />}
    </div>
  );
}
