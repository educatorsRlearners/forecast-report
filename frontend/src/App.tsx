import { useEffect, useRef } from "react";
import type { MouseEvent, ReactNode } from "react";
import { Button } from "react-aria-components";
import { LogOut } from "lucide-react";
import type { Role } from "./api/client";
import { useAuth } from "./auth/AuthContext";
import { Approvals } from "./pages/Approvals";
import { ClassSettings } from "./pages/ClassSettings";
import { ClassView } from "./pages/ClassView";
import { Commitments } from "./pages/Commitments";
import { Digest } from "./pages/Digest";
import { Focus } from "./pages/Focus";
import { Guide } from "./pages/Guide";
import { Resources } from "./pages/Resources";
import { Home } from "./pages/Home";
import { MyWeek } from "./pages/MyWeek";
import { InstructorHome } from "./pages/InstructorHome";
import { MyProgress } from "./pages/MyProgress";
import { Forbidden, Loading, LoadFailed, NotFound } from "./pages/Messages";
import { SignIn } from "./pages/SignIn";
import { SupportReport } from "./pages/SupportReport";
import { ThemeToggle } from "./components/ThemeToggle";
import { Link, useRouter } from "./router";
import { ROUTES, homeFor } from "./routes";

const ROLE_ROUTES: Record<string, Role> = {
  [ROUTES.student]: "student",
  [ROUTES.instructor]: "instructor",
  [ROUTES.advisor]: "advisor",
};

function Redirect({ to }: { to: string }) {
  const { navigate } = useRouter();
  useEffect(() => navigate(to, { replace: true }), [navigate, to]);
  return null;
}

// Screens inside a role's area. Each renders only for that role.
const PAGE_ROUTES: Record<string, { role: Role; page: () => ReactNode }> = {
  [ROUTES.studentCommitments]: { role: "student", page: () => <Commitments /> },
  [ROUTES.studentWeek]: { role: "student", page: () => <MyWeek /> },
  [ROUTES.studentResources]: { role: "student", page: () => <Resources /> },
  [ROUTES.studentFocus]: { role: "student", page: () => <Focus /> },
  [ROUTES.studentGuide]: { role: "student", page: () => <Guide /> },
  [ROUTES.instructorApprovals]: { role: "instructor", page: () => <Approvals /> },
  [ROUTES.instructorSettings]: { role: "instructor", page: () => <ClassSettings /> },
};

/** Client-side guard only: the server stays the enforcer. */
function RoleRoute({ role, page }: { role: Role; page?: () => ReactNode }) {
  const { token, me, meLoading, meError, retryMe, forbiddenAt } = useAuth();
  const { path, search } = useRouter();

  if (token === null) return <Redirect to={`${ROUTES.signIn}?next=${encodeURIComponent(path + search)}`} />;
  if (meError && meError.kind !== "unauthorized") return <LoadFailed onRetry={retryMe} />;
  if (meLoading || !me) return <Loading />;
  if (me.role !== role || forbiddenAt === path) return <Forbidden />;
  if (page) return <>{page()}</>;
  if (role === "student") return <MyProgress />;
  if (role === "instructor") return <InstructorHome />;
  return <Home role={role} />;
}

/** The class view, digest and support screens are for the instructor; anyone else is sent to their own home
 * before the page mounts, so no instructor data is requested. */
function InstructorOnlyRoute({ page, ownForbidden = false }: { page: () => ReactNode; ownForbidden?: boolean }) {
  const { token, me, meLoading, meError, retryMe, forbiddenAt } = useAuth();
  const { path, search } = useRouter();
  if (token === null) return <Redirect to={`${ROUTES.signIn}?next=${encodeURIComponent(path + search)}`} />;
  if (meError && meError.kind !== "unauthorized") return <LoadFailed onRetry={retryMe} />;
  if (meLoading || !me) return <Loading />;
  if (me.role !== "instructor") return <Redirect to={homeFor(me.role)} />;
  if (forbiddenAt === path && !ownForbidden) return <Forbidden />;
  return <>{page()}</>;
}

const SUPPORT_PATH = new RegExp(`^${ROUTES.instructorSupport.replace(":studentId", "([^/]+)")}$`);

const INSTRUCTOR_ONLY: Record<string, () => ReactNode> = {
  [ROUTES.instructorClass]: () => <ClassView />,
  [ROUTES.instructorDigest]: () => <Digest />,
};

function SignInRoute() {
  const { token, me } = useAuth();
  if (token !== null && me) return <Redirect to={homeFor(me.role)} />;
  return <SignIn />;
}

function RootRoute() {
  const { token, me, meLoading } = useAuth();
  if (token === null) return <Redirect to={ROUTES.signIn} />;
  if (meLoading || !me) return <Loading />;
  return <Redirect to={homeFor(me.role)} />;
}

function Routes() {
  const { path } = useRouter();
  const clean = path.length > 1 ? path.replace(/\/+$/, "") : path;
  if (clean === "/" || clean === "/app") return <RootRoute />;
  if (clean === ROUTES.signIn) return <SignInRoute />;
  const supportMatch = SUPPORT_PATH.exec(clean);
  if (supportMatch) {
    const studentId = decodeURIComponent(supportMatch[1]);
    return <InstructorOnlyRoute ownForbidden page={() => <SupportReport key={studentId} studentId={studentId} />} />;
  }
  const instructorOnly = INSTRUCTOR_ONLY[clean];
  if (instructorOnly) return <InstructorOnlyRoute page={instructorOnly} />;
  const role = ROLE_ROUTES[clean];
  if (role) return <RoleRoute role={role} />;
  const screen = PAGE_ROUTES[clean];
  if (screen) return <RoleRoute role={screen.role} page={screen.page} />;
  return <NotFound />;
}

/** Screens built around wide tables use the full width of the window; the rest keep a readable column. */
const WIDE_PATH = /^\/app\/instructor\/(class|digest|approvals|students\/)/;

function Shell({ children }: { children: ReactNode }) {
  const { me, signOut } = useAuth();
  const { navigate, path } = useRouter();
  const wide = WIDE_PATH.test(path);
  const main = useRef<HTMLElement>(null);

  const skip = (event: MouseEvent) => {
    event.preventDefault();
    main.current?.focus();
  };

  return (
    <>
      <a href="#main" className="skip-link" onClick={skip}>
        Skip to main content
      </a>
      <header className="nav">
        <span className="nav-brand">Forecast Report</span>
        {me ? (
          <nav aria-label="Main" className="nav-links">
            <Link to={homeFor(me.role)}>Home</Link>
            <ThemeToggle />
            <Button
              className="btn btn-secondary"
              onPress={() => {
                signOut();
                navigate(ROUTES.signIn, { replace: true });
              }}
            >
              <LogOut size={16} aria-hidden={true} />
              Sign out
            </Button>
          </nav>
        ) : (
          <div className="nav-links">
            <ThemeToggle />
          </div>
        )}
      </header>
      <main id="main" ref={main} tabIndex={-1} className={wide ? "page page-wide" : "page"}>
        {children}
      </main>
    </>
  );
}

export function App() {
  return (
    <Shell>
      <Routes />
    </Shell>
  );
}
