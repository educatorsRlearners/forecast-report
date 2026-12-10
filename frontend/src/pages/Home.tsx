import { useAuth } from "../auth/AuthContext";
import { PageHeading } from "../components/PageHeading";
import { StatusChip } from "../components/StatusChip";
import type { Role } from "../api/client";
import { Link } from "../router";
import { ROLE_LABEL, ROUTES } from "../routes";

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
      {role === "student" && (
        <ul className="link-list">
          <li>
            <Link to={ROUTES.studentCommitments}>My commitments</Link>
          </li>
          <li>
            <Link to={ROUTES.studentWeek}>My week</Link>
          </li>
          <li>
            <Link to={ROUTES.studentGuide}>Guide</Link>
          </li>
        </ul>
      )}
      {role === "instructor" && (
        <ul className="link-list">
          <li>
            <Link to={ROUTES.instructorApprovals}>Approvals</Link>
          </li>
          <li>
            <Link to={ROUTES.instructorSettings}>Class settings</Link>
          </li>
        </ul>
      )}
      <p className="text-note">Your screens will appear here as they are built.</p>
    </div>
  );
}
