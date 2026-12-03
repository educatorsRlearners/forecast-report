import { PageHeading } from "../components/PageHeading";
import { useAuth } from "../auth/AuthContext";
import { Link } from "../router";
import { ROUTES, homeFor } from "../routes";

export function Forbidden() {
  const { me } = useAuth();
  return (
    <div className="stack">
      <PageHeading title="You do not have access to this page" />
      <p>This page is for a different kind of account.</p>
      <p>
        <Link to={me ? homeFor(me.role) : ROUTES.signIn}>{me ? "Go to your home page" : "Go to sign in"}</Link>
      </p>
    </div>
  );
}

export function NotFound() {
  const { me } = useAuth();
  return (
    <div className="stack">
      <PageHeading title="Page not found" />
      <p>There is nothing at this address.</p>
      <p>
        <Link to={me ? homeFor(me.role) : ROUTES.signIn}>{me ? "Go to your home page" : "Go to sign in"}</Link>
      </p>
    </div>
  );
}

export function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="stack">
      <PageHeading title="Something went wrong" />
      <p>Your account could not be loaded. Check your connection and try again.</p>
      <p>
        <button type="button" className="btn btn-secondary" onClick={onRetry}>
          Try again
        </button>
      </p>
    </div>
  );
}

export function Loading() {
  return (
    <p role="status" className="text-note">
      Loading
    </p>
  );
}
