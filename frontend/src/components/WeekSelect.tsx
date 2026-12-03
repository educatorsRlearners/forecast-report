import { WEEKS } from "../api/scores";

export function WeekSelect({ id, value, onChange }: { id: string; value: number; onChange: (week: number) => void }) {
  return (
    <div className="field week-select">
      <label htmlFor={id}>Week</label>
      <select id={id} className="input" value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {WEEKS.map((w) => (
          <option key={w} value={w}>
            Week {w}
          </option>
        ))}
      </select>
    </div>
  );
}
