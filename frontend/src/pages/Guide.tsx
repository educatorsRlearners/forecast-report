import { useEffect, useRef } from "react";
import type { MouseEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { getCommitments, getSettings } from "../api/commitments";
import type { CommitmentSettings, Commitments } from "../api/commitments";
import { defaultWeek, getBootstrap, getProgress } from "../api/scores";
import type { StudentProgress } from "../api/scores";
import { hoursText } from "../commitments/types";
import { PageHeading } from "../components/PageHeading";
import guideContent from "../guide/content.json";
import { Link } from "../router";
import { ROUTES } from "../routes";
import { Loading } from "./Messages";
import { useOwnClass } from "./Commitments";

type Values = Record<string, string>;
type Variant = { needs: string[]; text: string; link?: string };
/** A card with the student's own numbers: the first variant whose values are all known, else the example, else nothing. */
type OwnBlock = { type: "own"; variants: Variant[]; example?: string; hiddenWhen?: string };
type Block =
  | { type: "p" | "h3"; text: string }
  | { type: "list"; items: string[] }
  | { type: "glossary"; items: { term: string; definition: string }[] }
  | { type: "link"; to: string; text: string }
  | OwnBlock;
interface GuideContent {
  title: string;
  intro: string;
  contentsLabel: string;
  error: string;
  pages: { id: string; heading: string; blocks: Block[] }[];
}

const content = guideContent as GuideContent;

const LINKS: Record<string, string> = { resources: ROUTES.studentResources, commitments: ROUTES.studentCommitments };

/** Adds a value only when it is a real number or a non-empty string, so no page shows "NaN" or "null". */
function put(values: Values, key: string, value: number | string | null | undefined) {
  if (typeof value === "number" && Number.isFinite(value)) values[key] = hoursText(value);
  else if (typeof value === "string" && value.trim() !== "") values[key] = value;
}

/** The student's own numbers, from whatever loaded. Anything missing falls back to the worked example. */
function ownValues(settings?: CommitmentSettings, commitments?: Commitments, progress?: StudentProgress): Values {
  const values: Values = {};
  const ratio = settings?.study_ratio;
  put(values, "ratio", ratio);
  if (settings?.credits && ratio) {
    put(values, "credits", settings.credits);
    put(values, "hours", settings.credits * ratio);
  }
  const schedule = commitments?.schedule;
  if (schedule && ratio) {
    put(values, "totalCredits", schedule.credits);
    put(values, "totalHours", schedule.credits * ratio);
  }
  // With no approved commitments, the Planning a week card says why instead of showing a number.
  if (commitments && !commitments.activeBaseline) {
    const status = commitments.baseline?.status;
    if (!commitments.baseline) values.noCommitments = "";
    else if (status === "pending") values.commitmentsPending = "";
    else if (status === "rejected") values.commitmentsRejected = "";
  }
  if (commitments?.activeBaseline) {
    const current = Math.max(...commitments.editableWeeks, 0);
    const latest = commitments.byWeek.filter((w) => w.week_number <= current && w.total !== null && w.total !== undefined).at(-1);
    if (latest) {
      put(values, "week", latest.week_number);
      put(values, "weekHours", latest.total);
    }
  }
  if (progress?.forecast.state === "final") {
    // The term is over: one card with the final score range, taken from the backend's score range label.
    put(values, "finalScoreRange", progress.scoreRange?.label);
  } else if (progress) {
    put(values, "scoreRange", progress.scoreRange?.label);
    put(values, "gapPoints", progress.gap?.points);
    put(values, "nextScoreRange", progress.gap?.nextScoreRange);
    const { label, message } = progress.forecast;
    put(values, "forecast", label);
    if (!label) put(values, "forecastMessage", message);
  }
  return values;
}

const fill = (text: string, values: Values) => text.replace(/\{(\w+)\}/g, (_, key: string) => values[key]);

function Own({ block, values }: { block: OwnBlock; values: Values }) {
  if (block.hiddenWhen && block.hiddenWhen in values) return null;
  const variant = block.variants.find((v) => v.needs.every((key) => key in values));
  if (!variant && !block.example) return null;
  const text = variant ? fill(variant.text, values) : block.example;
  return (
    <div className="card stack">
      <p>{variant?.link ? <Link to={LINKS[variant.link]}>{text}</Link> : text}</p>
    </div>
  );
}

function GuideBlock({ block, values }: { block: Block; values: Values }) {
  switch (block.type) {
    case "h3":
      return <h3>{block.text}</h3>;
    case "list":
      return (
        <ul>
          {block.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      );
    case "glossary":
      return (
        <dl className="stack">
          {block.items.map((item) => (
            <div key={item.term}>
              <dt>
                <strong>{item.term}</strong>
              </dt>
              <dd>{item.definition}</dd>
            </div>
          ))}
        </dl>
      );
    case "own":
      return <Own block={block} values={values} />;
    case "link":
      return (
        <p>
          <Link to={LINKS[block.to]}>{block.text}</Link>
        </p>
      );
    case "p":
      return <p>{block.text}</p>;
  }
}

/** The student Guide (spec §6.5, §12): six short pages of plain guidance, with the student's own numbers where they exist. */
export function Guide() {
  const { classId, studentId } = useOwnClass();
  const settings = useQuery({ queryKey: ["commitment-settings", classId], queryFn: () => getSettings(classId), retry: false });
  const commitments = useQuery({ queryKey: ["commitments", classId, studentId], queryFn: () => getCommitments(classId, studentId), retry: false });
  const bootstrap = useQuery({
    queryKey: ["bootstrap", classId],
    queryFn: ({ signal }) => getBootstrap(classId, signal),
    retry: false,
    staleTime: 60_000,
  });
  const week = defaultWeek(bootstrap.data);
  const progress = useQuery({
    queryKey: ["progress", classId, studentId, week],
    queryFn: ({ signal }) => getProgress(classId, studentId, week, signal),
    enabled: bootstrap.data !== undefined,
    retry: false,
  });

  const loading = settings.isLoading || commitments.isLoading || bootstrap.isLoading || progress.isLoading;
  const failed = settings.isError || commitments.isError || bootstrap.isError || progress.isError;
  const values = ownValues(settings.data, commitments.data, progress.data);

  const headings = useRef<Record<string, HTMLHeadingElement | null>>({});
  const goTo = (id: string) => headings.current[id]?.focus();

  // A link such as /app/student/guide#credit-hours opens on that page once the Guide has loaded.
  useEffect(() => {
    if (!loading) headings.current[window.location.hash.slice(1)]?.focus();
  }, [loading]);

  const onContents = (event: MouseEvent<HTMLAnchorElement>, id: string) => {
    event.preventDefault();
    window.history.replaceState(null, "", `#${id}`);
    goTo(id);
  };

  return (
    <div className="stack">
      <PageHeading title={content.title} />
      {loading ? (
        <Loading />
      ) : (
        <>
          <p>{content.intro}</p>
          {failed && <p role="alert">{content.error}</p>}
          <nav aria-label={content.contentsLabel}>
            <ol className="stack">
              {content.pages.map((page) => (
                <li key={page.id}>
                  <a href={`#${page.id}`} onClick={(event) => onContents(event, page.id)}>
                    {page.heading}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
          {content.pages.map((page) => (
            <section key={page.id} aria-labelledby={page.id} className="stack">
              <h2
                id={page.id}
                tabIndex={-1}
                ref={(el) => {
                  headings.current[page.id] = el;
                }}
              >
                {page.heading}
              </h2>
              {page.blocks.map((block, i) => (
                <GuideBlock key={i} block={block} values={values} />
              ))}
            </section>
          ))}
        </>
      )}
    </div>
  );
}
