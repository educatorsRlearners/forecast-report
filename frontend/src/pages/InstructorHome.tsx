import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../auth/AuthContext";
import { PageHeading } from "../components/PageHeading";
import { getClasses } from "../api/scores";
import { Link } from "../router";
import { ROUTES } from "../routes";

export function InstructorHome() {
  const { me } = useAuth();
  const classes = useQuery({ queryKey: ["classes"], queryFn: ({ signal }) => getClasses(signal), retry: false });
  return (
    <div className="stack">
      <PageHeading title="Instructor home" />
      <p>
        Signed in as <strong>{me?.displayName}</strong>
      </p>
      <section aria-labelledby="classes-heading" className="stack">
        <h2 id="classes-heading">Your classes</h2>
        {classes.isError && <p>Your classes could not be loaded.</p>}
        <ul className="plain-list">
          {classes.data?.map((c) => (
            <li key={c.id}>
              {c.name}: <Link to={`${ROUTES.present}?class=${encodeURIComponent(c.id)}`}>Present band counts</Link>
            </li>
          ))}
        </ul>
      </section>
      <ul className="link-list">
        <li>
          <Link to={ROUTES.instructorClass}>Class view</Link>
        </li>
        <li>
          <Link to={ROUTES.instructorDigest}>Digest</Link>
        </li>
        <li>
          <Link to={ROUTES.instructorApprovals}>Approvals</Link>
        </li>
        <li>
          <Link to={ROUTES.instructorSettings}>Class settings</Link>
        </li>
      </ul>
    </div>
  );
}
