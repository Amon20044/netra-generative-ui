import { NetraUiStyles } from "../components/UiClient";
import { PAGES } from "./content.generated";
import { NAV, urlFor } from "./nav";
import { expandRefs } from "./reference";
import { Shell, type NavGroup, type SearchEntry } from "./Shell";
import { headingsOf } from "./text";
import "./docs.css";

const groups: NavGroup[] = NAV.map((group) => ({
  title: group.title,
  items: group.slugs.map((slug) => ({ href: urlFor(slug), title: PAGES[slug]!.title })),
}));

const entries: SearchEntry[] = NAV.flatMap((group) => group.slugs.flatMap((slug) => {
  const { title, description, body } = PAGES[slug]!;
  const page = { href: urlFor(slug), page: title, group: group.title };
  return [{ ...page, text: description }, ...headingsOf(expandRefs(body)).map((h) => ({ ...page, href: `${page.href}#${h.id}`, heading: h.text }))];
}));

export default function Layout({ children }: { children: React.ReactNode }) {
  return <div className="netra-docs">
    <NetraUiStyles />
    <Shell groups={groups} entries={entries}>{children}</Shell>
  </div>;
}
