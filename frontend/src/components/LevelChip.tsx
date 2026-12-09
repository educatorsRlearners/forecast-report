import type { MouseEvent } from "react";
import type { SupportLevel } from "../api/support";
import { Tooltip } from "../ui";

// A level is never conveyed by colour alone: the chip always carries its text and its code.
// The tooltip repeats the legend rule. Chips in tables are not tab stops (30 students would add 30), so only
// a chip outside a table passes `focusable`. The legend itself shows the rule beside each chip, so it passes `tooltip={false}`.
export function LevelChip({ level, focusable = false, tooltip = true }: { level: SupportLevel | null; focusable?: boolean; tooltip?: boolean }) {
  if (level === null) return <span>No level</span>;
  const className = `tag level-chip level-${level.key}`;
  const body = (
    <>
      {level.label} <span className="level-code">({level.code})</span>
    </>
  );
  const text = LEVEL_LEGEND.find((entry) => entry.level.key === level.key)?.text;
  if (!tooltip || !text) return <span className={className}>{body}</span>;
  return (
    <Tooltip content={text} className={className} focusable={focusable}>
      {body}
    </Tooltip>
  );
}

// Workload bands, as the class view's Weekly hours column shows them. The cut points in the sentences, 50 and 60
// hours, are COULD_HELP_FROM and NEEDS_SUPPORT_FROM in backend/app/commitments.py: change both together.
// The sentences describe the week, never the student (spec §15).
export const WORKLOAD_LEGEND: { key: string; label: string; code: string; text: string }[] = [
  { key: "on_track", label: "On track", code: "+", text: "Under 50 hours in the week." },
  { key: "could_help", label: "Could help", code: "avg", text: "50 hours or more in the week, but under 60." },
  { key: "needs_support", label: "Needs support", code: "-", text: "60 hours or more in the week." },
  { key: "not_reported", label: "Not reported", code: "n/a", text: "No approved baseline for this week, so there are no hours to count." },
];

const NOT_REPORTED = WORKLOAD_LEGEND[3];

const WORKLOAD_TONE: Record<string, string> = {
  on_track: "level-on_track",
  could_help: "level-check_in",
  needs_support: "level-support_recommended",
  not_reported: "level-none",
};

// An unknown band reads as Not reported. The support report's Factors table reuses this chip for every factor's
// band, where the workload sentence would be wrong, so it passes `tooltip={false}`, as does the Weekly hours legend.
export function WorkloadChip({ band, hours, tooltip = true }: { band: string; hours: number | null | undefined; tooltip?: boolean }) {
  const entry = WORKLOAD_LEGEND.find((e) => e.key === band) ?? NOT_REPORTED;
  const className = `tag level-chip ${WORKLOAD_TONE[entry.key]}`;
  const body = (
    <>
      {hours != null && <>{hours} h, </>}
      {entry.label} <span className="level-code">({entry.code})</span>
    </>
  );
  if (!tooltip) return <span className={className}>{body}</span>;
  return (
    <Tooltip content={entry.text} className={className}>
      {body}
    </Tooltip>
  );
}

export const LEVEL_LEGEND: { level: SupportLevel; text: string }[] = [
  { level: { key: "on_track", label: "On track", code: "+" }, text: "No factor needs support, and at most one could help." },
  { level: { key: "check_in", label: "Check-in could help", code: "avg" }, text: "One factor needs support, or two or more could help." },
  { level: { key: "support_recommended", label: "Support recommended", code: "-" }, text: "Two factors need support." },
  { level: { key: "priority_support", label: "Priority support", code: "- -" }, text: "Three or more factors need support." },
];

const LEGEND_HEADING_ID = "level-legend-heading";

export function LevelLegend() {
  return (
    <section aria-labelledby={LEGEND_HEADING_ID} className="stack">
      <h2 id={LEGEND_HEADING_ID} tabIndex={-1}>
        Support levels
      </h2>
      <ul className="plain-list">
        {LEVEL_LEGEND.map(({ level, text }) => (
          <li key={level.key}>
            <LevelChip level={level} tooltip={false} /> {text}
          </li>
        ))}
      </ul>
      <p className="text-note">
        These levels are rules applied to this class&apos;s data, not a prediction about a student. Use them to start a conversation.
      </p>
    </section>
  );
}

const WORKLOAD_HEADING_ID = "workload-legend-heading";

// The keyboard and screen reader route to the workload sentences, since table chips open their tooltips on hover
// only. Nothing here is focusable.
export function WorkloadLegend() {
  return (
    <section aria-labelledby={WORKLOAD_HEADING_ID} className="stack">
      <h2 id={WORKLOAD_HEADING_ID}>Weekly hours</h2>
      <ul className="plain-list">
        {WORKLOAD_LEGEND.map(({ key, text }) => (
          <li key={key}>
            <WorkloadChip band={key} hours={null} tooltip={false} /> {text}
          </li>
        ))}
      </ul>
      <p className="text-note">
        Weekly hours add up class time and study for this class and the student&apos;s other classes, work, child care, elder care
        and activities, from the approved baseline and that week&apos;s updates.
      </p>
    </section>
  );
}

// An in-page anchor to the legend, for keyboard and touch users who cannot hover a chip. A plain anchor, not the
// router `Link`, so the fragment is not treated as a route; the click handler (Enter fires it too) focuses the heading
// without changing the URL or adding a history entry, like the skip link in App.tsx.
function focusLegend(event: MouseEvent<HTMLAnchorElement>) {
  event.preventDefault();
  document.getElementById(LEGEND_HEADING_ID)?.focus();
}

export function LevelLegendLink() {
  return (
    <p>
      <a href={`#${LEGEND_HEADING_ID}`} onClick={focusLegend}>
        What the support levels mean
      </a>
    </p>
  );
}
