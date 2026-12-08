import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getMyResources } from "../api/resources";
import { PageHeading } from "../components/PageHeading";
import { ResourceCard, byCategory } from "../components/ResourceCard";
import { Loading } from "./Messages";

/** Student Resources screen: suggested by the instructor, suggested for you, then the searchable directory.
 * It shows no factor name, level or reason for a suggestion. */
export function Resources() {
  const resources = useQuery({ queryKey: ["my-resources"], queryFn: ({ signal }) => getMyResources(signal), retry: false });
  const [search, setSearch] = useState("");

  if (resources.isPending) return <Loading />;
  if (resources.isError || !resources.data) {
    return (
      <div className="stack">
        <PageHeading title="Resources" />
        <div role="alert" className="stack">
          <p>Resources could not be loaded. Check your connection and try again.</p>
          <p>
            <button type="button" className="btn btn-secondary" onClick={() => void resources.refetch()}>
              Try again
            </button>
          </p>
        </div>
      </div>
    );
  }

  const { directory, suggestedByInstructor, suggestedForYou } = resources.data;
  const term = search.trim().toLowerCase();
  const shown = directory.filter((r) => `${r.name} ${r.description}`.toLowerCase().includes(term));

  return (
    <div className="stack">
      <PageHeading title="Resources" />
      <p className="text-note">Campus services you can use. Only you can see your suggestions.</p>

      <section aria-labelledby="by-instructor" className="stack">
        <h2 id="by-instructor">Suggested by your instructor</h2>
        {suggestedByInstructor.length === 0 ? (
          <p>Your instructor has not suggested anything yet.</p>
        ) : (
          <ul className="resource-list">
            {suggestedByInstructor.map((r) => (
              <ResourceCard key={r.id} resource={r} headingLevel={3} note={r.message && `Message from your instructor: ${r.message}`} />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="for-you" className="stack">
        <details className="disclosure stack">
        <summary><h2 id="for-you">Suggested for you</h2></summary>
        {suggestedForYou.length === 0 ? (
          <p>There are no suggestions for you right now. The directory below lists everything.</p>
        ) : (
          suggestedForYou.map((group) => (
            <div key={group.heading} className="stack">
              <h3>{group.heading}</h3>
              <ul className="resource-list">
                {group.resources.map((r) => (
                  <ResourceCard key={r.id} resource={r} />
                ))}
              </ul>
            </div>
          ))
        )}
        </details>
      </section>

      <section aria-labelledby="directory" className="stack">
        <details className="disclosure stack">
        <summary><h2 id="directory">Resource directory</h2></summary>
        {directory.length === 0 ? (
          <p>There are no resources listed yet.</p>
        ) : (
          <>
            <div className="field">
              <label htmlFor="resource-search">Search resources</label>
              <input id="resource-search" type="search" className="input" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            {shown.length === 0 ? (
              <p role="status">No resources match your search.</p>
            ) : (
              byCategory(shown).map(([category, items]) => (
                <div key={category} className="stack">
                  <h3>{category}</h3>
                  <ul className="resource-list">
                    {items.map((r) => (
                      <ResourceCard key={r.id} resource={r} />
                    ))}
                  </ul>
                </div>
              ))
            )}
          </>
        )}
        </details>
      </section>
    </div>
  );
}
