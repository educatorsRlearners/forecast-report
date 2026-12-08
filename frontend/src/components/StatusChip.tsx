import { CircleDot, Info, ShieldCheck } from "lucide-react";
import type { ComponentType } from "react";

// A status is never conveyed by colour alone: every chip carries a visible text
// label and an icon, and `label` is required.
export type StatusTone = "neutral" | "accent" | "outline";

const TONES: Record<StatusTone, { className: string; Icon: ComponentType<{ size?: number; "aria-hidden"?: boolean }> }> = {
  neutral: { className: "tag tag-neutral", Icon: Info },
  accent: { className: "tag tag-accent", Icon: CircleDot },
  outline: { className: "tag tag-outline", Icon: ShieldCheck },
};

export const STATUS_TONES = Object.keys(TONES) as StatusTone[];

export function StatusChip({ tone, label }: { tone: StatusTone; label: string }) {
  const { className, Icon } = TONES[tone];
  return (
    <span className={`${className} status-chip`}>
      <Icon size={14} aria-hidden={true} />
      <span>{label}</span>
    </span>
  );
}
