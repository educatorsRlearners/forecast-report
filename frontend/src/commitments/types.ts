import type { CommitmentSettings, WorkloadBand } from "../api/commitments";

export type ActivityType = CommitmentSettings["activity_types"][number];

export const BAND_LABEL: Record<WorkloadBand, string> = {
  on_track: "On track",
  could_help: "Check-in could help",
  needs_support: "Needs support",
};

export const typeLabel = (types: ActivityType[], id: string) => types.find((t) => t.id === id)?.label ?? id;

/** Whole hours stay whole, halves show as .5. */
export const hoursText = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(Number(n.toFixed(2))));
