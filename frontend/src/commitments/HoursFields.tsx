import { useId } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { ActivityType } from "./types";
import { MAX_ACTIVITIES, MAX_NAME, MAX_OTHER_CLASSES } from "./form";
import type { FormErrors, FormState, OtherClassRow } from "./form";

export function NumberField({
  label,
  value,
  onChange,
  error,
  max,
  step = 0.5,
  hint,
  min = 0,
  onBlur,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  max: number;
  step?: number;
  hint?: string;
  min?: number;
  onBlur?: () => void;
}) {
  const id = useId();
  const noteId = `${id}-note`;
  const errorId = `${id}-error`;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className="input"
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hint ? noteId : "", error ? errorId : ""].filter(Boolean).join(" ") || undefined}
      />
      {hint && (
        <p id={noteId} className="text-note">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}

function TextInput({
  label,
  value,
  onChange,
  error,
  maxLength,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  maxLength: number;
  hint?: string;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className="input"
        type="text"
        value={value}
        maxLength={maxLength + 10}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hint ? `${id}-note` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined}
      />
      {hint && (
        <p id={`${id}-note`} className="text-note">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}

/** Work, care, activities and other classes: the sections a weekly update can replace. */
export function HoursFields({
  state,
  onChange,
  errors,
  activityTypes,
  usedTypes,
  registrarClasses = null,
}: {
  state: FormState;
  onChange: (next: FormState) => void;
  errors: FormErrors;
  activityTypes: ActivityType[];
  /** Types already on the student's entries stay selectable even when hidden. */
  usedTypes: string[];
  /** The student's other classes from the registrar. When given they are listed, not edited. */
  registrarClasses?: OtherClassRow[] | null;
}) {
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => onChange({ ...state, [key]: value });
  const selectable = activityTypes.filter((t) => !t.hidden || usedTypes.includes(t.id));

  return (
    <>
      <fieldset className="form-section">
        <legend>Work and care</legend>
        <NumberField label="Work, hours a week" max={80} value={state.work} onChange={(v) => set("work", v)} error={errors.work} />
        <NumberField label="Child care, hours a week" max={80} value={state.childcare} onChange={(v) => set("childcare", v)} error={errors.childcare} />
        <NumberField label="Elder care, hours a week" max={80} value={state.eldercare} onChange={(v) => set("eldercare", v)} error={errors.eldercare} />
      </fieldset>

      <fieldset className="form-section">
        <legend>Extracurricular activities</legend>
        {state.activities.length === 0 && <p className="text-note">No activities added.</p>}
        {state.activities.map((a, i) => (
          <div className="row-group" key={i} role="group" aria-label={`Activity ${i + 1}`}>
            <ActivityTypeSelect
              label={`Activity ${i + 1} type`}
              value={a.type}
              options={selectable}
              error={errors[`activities.${i}.type`]}
              onChange={(type) => set("activities", state.activities.map((row, j) => (j === i ? { ...row, type } : row)))}
            />
            <NumberField
              label={`Activity ${i + 1} hours a week`}
              max={40}
              value={a.hours}
              error={errors[`activities.${i}.hours`]}
              onChange={(hours) => set("activities", state.activities.map((row, j) => (j === i ? { ...row, hours } : row)))}
            />
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => set("activities", state.activities.filter((_, j) => j !== i))}
            >
              <Trash2 size={16} aria-hidden={true} />
              Remove activity {i + 1}
            </button>
          </div>
        ))}
        {errors.activities && <p className="field-error">{errors.activities}</p>}
        <button
          type="button"
          className="btn btn-secondary"
          disabled={state.activities.length >= MAX_ACTIVITIES}
          onClick={() => set("activities", [...state.activities, { type: "", hours: "0" }])}
        >
          <Plus size={16} aria-hidden={true} />
          Add an activity
        </button>
        {state.activities.length >= MAX_ACTIVITIES && <p className="text-note">You have added the most activities you can ({MAX_ACTIVITIES}).</p>}
      </fieldset>

      {registrarClasses ? (
        <fieldset className="form-section" data-testid="registrar-classes">
          <legend>Other classes</legend>
          <p className="text-note">
            These come from your registrar schedule, so you do not enter them. Each counts one hour of class a week for each credit, and its study
            time is part of your study plan below.
          </p>
          {registrarClasses.length === 0 ? (
            <p>Your schedule lists no other classes.</p>
          ) : (
            <ul className="plain-list">
              {registrarClasses.map((c) => (
                <li key={c.name}>
                  {c.name}: {c.credits} credits, {c.classTime} hours of class a week
                </li>
              ))}
            </ul>
          )}
        </fieldset>
      ) : (
      <fieldset className="form-section">
        <legend>Other classes</legend>
        <p className="text-note">Enter a course code or short title only, such as BIO 101.</p>
        {state.otherClasses.length === 0 && <p className="text-note">No other classes added.</p>}
        {state.otherClasses.map((c, i) => {
          const update = (patch: Partial<typeof c>) =>
            set("otherClasses", state.otherClasses.map((row, j) => (j === i ? { ...row, ...patch } : row)));
          return (
            <div className="row-group" key={i} role="group" aria-label={`Other class ${i + 1}`}>
              <TextInput
                label={`Other class ${i + 1} name or code`}
                value={c.name}
                maxLength={MAX_NAME}
                error={errors[`otherClasses.${i}.name`]}
                onChange={(name) => update({ name })}
              />
              <NumberField label={`Other class ${i + 1} credits`} max={10} step={0.5} value={c.credits} error={errors[`otherClasses.${i}.credits`]} onChange={(credits) => update({ credits })} />
              <NumberField label={`Other class ${i + 1} class time, hours a week`} max={20} value={c.classTime} error={errors[`otherClasses.${i}.classTime`]} onChange={(classTime) => update({ classTime })} />
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => set("otherClasses", state.otherClasses.filter((_, j) => j !== i))}
              >
                <Trash2 size={16} aria-hidden={true} />
                Remove other class {i + 1}
              </button>
            </div>
          );
        })}
        {errors.otherClasses && <p className="field-error">{errors.otherClasses}</p>}
        <button
          type="button"
          className="btn btn-secondary"
          disabled={state.otherClasses.length >= MAX_OTHER_CLASSES}
          onClick={() => set("otherClasses", [...state.otherClasses, { name: "", credits: "0", classTime: "0" }])}
        >
          <Plus size={16} aria-hidden={true} />
          Add another class
        </button>
        {state.otherClasses.length >= MAX_OTHER_CLASSES && <p className="text-note">You have added the most other classes you can ({MAX_OTHER_CLASSES}).</p>}
      </fieldset>
      )}
    </>
  );
}

function ActivityTypeSelect({
  label,
  value,
  options,
  error,
  onChange,
}: {
  label: string;
  value: string;
  options: ActivityType[];
  error?: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        className="input"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      >
        <option value="">Choose a type</option>
        {options.map((t) => (
          <option key={t.id} value={t.id}>
            {t.label}
          </option>
        ))}
      </select>
      {error && (
        <p id={`${id}-error`} className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}
