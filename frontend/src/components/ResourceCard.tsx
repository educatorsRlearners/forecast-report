import type { ResourceView } from "../api/resources";

/** One resource: name, description and the practical details. A detail that is empty is left out. */
export function ResourceCard({
  resource,
  note,
  date,
  headingLevel = 4,
}: {
  resource: ResourceView;
  note?: string | null;
  date?: string;
  /** The card name is one level below the heading above it: 3 under an h2, 4 under an h3. */
  headingLevel?: 3 | 4;
}) {
  const Name = headingLevel === 3 ? "h3" : "h4";
  const details: [string, string][] = [
    ["Where", resource.location],
    ["Hours", resource.hours],
    ["Contact", resource.contact],
    ["Cost", resource.cost],
    ["Who it is for", resource.audience],
  ];
  return (
    <li className="card stack resource-card">
      <Name className="card-title">{resource.name}</Name>
      {date && <p className="text-note">Referred on {date}</p>}
      {note && <p>{note}</p>}
      <p>{resource.description}</p>
      <dl className="resource-details">
        {details
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        {resource.link && (
          <div>
            <dt>Link</dt>
            <dd>
              <a href={resource.link} rel="noopener noreferrer">
                {resource.link}
              </a>
            </dd>
          </div>
        )}
      </dl>
    </li>
  );
}

/** Resources grouped by their category, in the order the categories first appear. */
export function byCategory(resources: ResourceView[]): [string, ResourceView[]][] {
  const groups = new Map<string, ResourceView[]>();
  for (const r of resources) groups.set(r.category, [...(groups.get(r.category) ?? []), r]);
  return [...groups.entries()];
}
