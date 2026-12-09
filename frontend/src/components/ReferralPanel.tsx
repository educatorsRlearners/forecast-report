import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Send } from "lucide-react";
import { ApiError } from "../api/client";
import { addReferrals, listClassResources, listReferrals } from "../api/resources";
import { ResourceCard, byCategory } from "./ResourceCard";

export const MAX_MESSAGE = 500;

const dateText = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** The instructor's referral form and the student's referrals list, for the support report.
 * Self-contained: it reads the class catalogue and this student's referrals itself. */
export function ReferralPanel({ classId, studentId }: { classId: string; studentId: string }) {
  const queryClient = useQueryClient();
  const catalogue = useQuery({ queryKey: ["class-resources", classId], queryFn: ({ signal }) => listClassResources(classId, signal), retry: false });
  const referrals = useQuery({ queryKey: ["referrals", classId, studentId], queryFn: ({ signal }) => listReferrals(classId, studentId, signal), retry: false });
  const [chosen, setChosen] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [shown, setShown] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const picker = useRef<HTMLFieldSetElement>(null);
  const messageBox = useRef<HTMLTextAreaElement>(null);
  const focusPicker = () => picker.current?.querySelector<HTMLInputElement>('input[type="checkbox"]')?.focus();

  const send = useMutation({
    mutationFn: () => addReferrals(classId, studentId, { resource_ids: chosen, message: message.trim() === "" ? null : message }),
    onSuccess: async (made) => {
      setSent(`Referral sent: ${made.length === 1 ? "1 resource" : `${made.length} resources`}.`);
      setChosen([]);
      setMessage("");
      setShown(false);
      setServerError(null);
      await queryClient.invalidateQueries({ queryKey: ["referrals", classId, studentId] });
      status.current?.focus();
    },
    onError: (error) => {
      const message = error instanceof ApiError ? error.message : "The referral could not be sent. Try again.";
      setServerError(message);
      // Move focus to the field the message belongs to.
      if (/message/i.test(message)) messageBox.current?.focus();
      else focusPicker();
    },
  });

  const resourceError = chosen.length === 0 ? "Choose at least one resource." : null;
  const messageError = message.length > MAX_MESSAGE ? `The message can be at most ${MAX_MESSAGE} characters.` : null;
  // A server message that names the message belongs beside that field, any other beside the picker.
  const serverOnMessage = serverError !== null && /message/i.test(serverError);
  const pickerError = (shown ? resourceError : null) ?? (serverError !== null && !serverOnMessage ? serverError : null);
  const textError = (shown ? messageError : null) ?? (serverOnMessage ? serverError : null);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setShown(true);
    setSent(null);
    setServerError(null);
    if (resourceError || messageError) {
      // Focus the first invalid field, in page order.
      if (resourceError) focusPicker();
      else messageBox.current?.focus();
      return;
    }
    send.mutate();
  };

  const toggle = (id: string) => setChosen((now) => (now.includes(id) ? now.filter((x) => x !== id) : [...now, id]));

  return (
    <section aria-labelledby="referrals-title" className="stack">
      <h2 id="referrals-title">Referrals</h2>
      <form onSubmit={onSubmit} noValidate className="stack" aria-label="Refer to resources">
        {catalogue.isPending && <p role="status">Loading resources</p>}
        {catalogue.isError && (
          <p role="alert">
            Resources could not be loaded.{" "}
            <button type="button" className="btn btn-secondary" onClick={() => void catalogue.refetch()}>
              Try again
            </button>
          </p>
        )}
        {catalogue.data && (
          <fieldset ref={picker} className="stack" aria-describedby={pickerError ? "referral-resources-error" : undefined}>
            <legend>Resources to suggest</legend>
            {/* At the top, beside the first checkbox, where a failed Send puts focus: the picker is long. */}
            {pickerError && (
              <p id="referral-resources-error" role="alert" className="field-error">
                {pickerError}
              </p>
            )}
            {byCategory(catalogue.data).map(([category, items]) => (
              <fieldset key={category} className="stack">
                <legend>{category}</legend>
                {items.map((r) => (
                  <label key={r.id} className="check">
                    <input type="checkbox" checked={chosen.includes(r.id)} onChange={() => toggle(r.id)} /> {r.name}
                  </label>
                ))}
              </fieldset>
            ))}
          </fieldset>
        )}
        <div className="field">
          <label htmlFor="referral-message">Message to the student (optional)</label>
          <textarea
            id="referral-message"
            ref={messageBox}
            className="input"
            rows={3}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            aria-invalid={textError ? true : undefined}
            aria-describedby={`referral-count${textError ? " referral-message-error" : ""}`}
          />
          <p id="referral-count" className="text-note">
            {message.length} of {MAX_MESSAGE} characters
          </p>
          {textError && (
            <p id="referral-message-error" role="alert" className="field-error">
              {textError}
            </p>
          )}
        </div>
        <p>
          <button type="submit" className="btn btn-primary" disabled={send.isPending}>
            <Send size={16} aria-hidden={true} />
            Send
          </button>
        </p>
        <p ref={status} tabIndex={-1} role="status">
          {sent}
        </p>
      </form>

      {referrals.isError ? (
        <p role="alert">The referrals could not be loaded.</p>
      ) : !referrals.data ? (
        <p>Loading referrals</p>
      ) : referrals.data.length === 0 ? (
        <p>No referrals yet</p>
      ) : (
        <ul className="resource-list" aria-label="Referrals so far">
          {referrals.data.map((r) => (
            <ResourceCard key={r.id} resource={r.resource} headingLevel={3} note={r.message && `Message: ${r.message}`} date={dateText(r.created_at)} />
          ))}
        </ul>
      )}
    </section>
  );
}
