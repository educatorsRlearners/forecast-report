import { useEffect, useRef } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { acknowledgeGoalMet, getMyFocus } from "../api/resources";
import { PageHeading } from "../components/PageHeading";
import { Loading } from "./Messages";

export const FOCUS_OFF = "Your instructor will share this after you've had a chance to talk.";
export const NO_FOCUS = "No focus area: all on track";

/** Student My focus screen. While the instructor's switch is off it shows one sentence and nothing else. */
export function Focus() {
  // gcTime 0: a revisit asks the server again, so an acknowledged goal is not shown from the cache.
  const focus = useQuery({ queryKey: ["my-focus"], queryFn: ({ signal }) => getMyFocus(signal), retry: false, gcTime: 0 });
  const acknowledge = useMutation({ mutationFn: acknowledgeGoalMet });
  const acknowledged = useRef<string | null>(null);
  const factor = focus.data?.goalMetAcknowledgement?.factor;

  useEffect(() => {
    // Shown once: tell the server as soon as it is on screen.
    if (factor && acknowledged.current !== factor) {
      acknowledged.current = factor;
      acknowledge.mutate(factor);
    }
  }, [factor, acknowledge]);

  if (focus.isPending) return <Loading />;
  if (focus.isError || !focus.data) {
    return (
      <div className="stack">
        <PageHeading title="My focus" />
        <div role="alert" className="stack">
          <p>My focus could not be loaded. Check your connection and try again.</p>
          <p>
            <button type="button" className="btn btn-secondary" onClick={() => void focus.refetch()}>
              Try again
            </button>
          </p>
        </div>
      </div>
    );
  }

  const data = focus.data;
  if (!data.enabled) {
    return (
      <div className="stack">
        <PageHeading title="My focus" />
        <p>{FOCUS_OFF}</p>
      </div>
    );
  }

  return (
    <div className="stack">
      <PageHeading title="My focus" />
      {data.goalMetAcknowledgement && <p role="status">{data.goalMetAcknowledgement.text}</p>}
      <section aria-labelledby="strengths" className="stack">
        <h2 id="strengths">Your strengths</h2>
        {data.strengths && data.strengths.length > 0 ? (
          <ul>
            {data.strengths.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        ) : (
          <p>Your strengths will show here as your week and your course work are recorded.</p>
        )}
      </section>
      <section aria-labelledby="focus-area" className="stack">
        <h2 id="focus-area">Your focus</h2>
        {data.focus ? (
          <>
            <p>
              <strong>{data.focus.label}</strong>
            </p>
            <p>Goal: {data.focus.goal}</p>
          </>
        ) : (
          <p>{NO_FOCUS}</p>
        )}
      </section>
    </div>
  );
}
