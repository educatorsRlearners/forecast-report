import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "../api/client";
import { getClassSettings, setShowFocus } from "../api/resources";

/** The instructor's switch for My focus. It applies to the whole class. */
export function FocusToggle({ classId }: { classId: string }) {
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: ["class-settings", classId], queryFn: ({ signal }) => getClassSettings(classId, signal), retry: false });
  const change = useMutation({
    mutationFn: (value: boolean) => setShowFocus(classId, value),
    onSuccess: (saved) => queryClient.setQueryData(["class-settings", classId], saved),
  });

  if (settings.isError) return <p role="alert">The My focus switch could not be loaded.</p>;
  if (!settings.data) return <p role="status">Loading</p>;
  const on = settings.data.show_focus;
  return (
    <div className="stack focus-toggle">
      <label className="check">
        <input type="checkbox" checked={on} disabled={change.isPending} onChange={(e) => change.mutate(e.target.checked)} /> Show My focus to
        students
      </label>
      <p aria-live="polite">My focus is {on ? "on" : "off"}.</p>
      <p className="text-note">This applies to every student in this class.</p>
      {change.isError && (
        <p role="alert" className="field-error">
          {change.error instanceof ApiError ? change.error.message : "That could not be saved. Try again."}
        </p>
      )}
    </div>
  );
}
