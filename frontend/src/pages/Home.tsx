import { useAuth } from "../auth/AuthContext";
import { PageHeading } from "../components/PageHeading";
import { StatusChip } from "../components/StatusChip";
import type { Role } from "../api/client";
import { ROLE_LABEL } from "../routes";

// A placeholder home for each role. The real screens arrive in later phases.
export function Home({ role }: { role: Role }) {
  const { me } = useAuth();
  const label = ROLE_LABEL[role];
  return (
    <div className="stack">
      <PageHeading title={`${label} home`} />
      <p>
        Signed in as <strong>{me?.displayName}</strong>
      </p>
      <p>
        <StatusChip tone="neutral" label={`Role: ${label}`} />
      </p>
      <p className="text-note">Your screens will appear here as they are built.</p>
    </div>
  );
}
