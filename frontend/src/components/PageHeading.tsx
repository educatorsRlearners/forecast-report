import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { useRouter } from "../router";

/** The page's one h1. Sets the document title and, after a route change, takes focus. */
export function PageHeading({ title, children }: { title: string; children?: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  const { navigations } = useRouter();

  useEffect(() => {
    document.title = `${title} | Forecast Report`;
  }, [title]);

  useEffect(() => {
    // Not on the first page load, so the skip link stays the first tab stop.
    if (navigations > 0) ref.current?.focus();
    // Runs once per mounted page: each route renders its own heading.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <h1 ref={ref} tabIndex={-1} className="page-heading">
      {children ?? title}
    </h1>
  );
}
