import Link from "next/link";
import { ArrowRight, Bot, CodeXml, FileText } from "lucide-react";
import { SITE_URL, SITE_NAME } from "../../lib/seo";
import { notFound } from "next/navigation";
import { PAGES } from "../content.generated";
import { Markdown } from "../Markdown";
import { NAV, SLUGS, urlFor } from "../nav";
import { expandRefs } from "../reference";
import { Outline } from "../Shell";
import { headingsOf } from "../text";

type Props = { params: Promise<{ slug?: string[] }> };

const slugOf = async (params: Props["params"]) => (await params).slug?.join("/") ?? "";

export async function generateMetadata({ params }: Props) {
  const slug = await slugOf(params);
  const page = PAGES[slug];
  if (!page) return {};
  const title = slug ? page.title : "Netra Engine documentation";
  const url = SITE_URL + urlFor(slug);
  const images = [SITE_URL + "/genui-1.png"];
  return {
    title, description: page.description, alternates: { canonical: url },
    openGraph: { title, description: page.description, url, siteName: SITE_NAME, type: "article", images },
    twitter: { card: "summary_large_image", title, description: page.description, images },
  };
}

export default async function Page({ params }: Props) {
  const slug = await slugOf(params);
  const at = SLUGS.indexOf(slug);
  const page = PAGES[slug];
  if (at < 0 || !page) notFound();
  const source = expandRefs(page.body);
  const headings = headingsOf(source);
  const previous = SLUGS[at - 1];
  const next = SLUGS[at + 1];

  const structured = {
    "@context": "https://schema.org", "@type": "TechArticle", headline: page.title,
    description: page.description, url: SITE_URL + urlFor(slug), inLanguage: "en",
    about: { "@id": SITE_URL + "/#netra-engine" },
    isPartOf: { "@type": "WebSite", name: SITE_NAME, url: SITE_URL },
  };
  return <div className="nd-page">
    <script type="application/ld+json" dangerouslySetInnerHTML={{__html:JSON.stringify(structured).replace(/</g,"\\u003c")}}/>
    <article className="nd-article">
      <div className={slug === "" ? "nd-hero" : "nd-title"}>
      <p className="nd-eyebrow"><Link href="/docs">Docs</Link><span aria-hidden>/</span>{NAV.find((group) => group.slugs.includes(slug))?.title}</p>
      <h1>{page.title}</h1>
      <p className="nd-lead">{page.description}</p>
      {slug === "" && <div className="nd-actions">
        <Link className="board-btn board-btn-primary" href="/docs/quickstart"><CodeXml size={16}/>Quick start<ArrowRight size={14}/></Link>
        <Link className="board-btn board-btn-secondary" href="/docs/agent"><Bot size={16}/>Set up with an agent</Link>
      </div>}
      </div>
      {headings.length > 1 && <details className="nd-toc-inline"><summary>On this page</summary><Outline headings={headings} /></details>}
      <Markdown source={source} />
      <nav className="nd-pager" aria-label="Previous and next page">
        {previous !== undefined && <Link href={urlFor(previous)} rel="prev"><span>Previous</span>{PAGES[previous]!.title}</Link>}
        {next !== undefined && <Link href={urlFor(next)} rel="next" data-next=""><span>Next</span>{PAGES[next]!.title}</Link>}
      </nav>
    </article>
    <div className="nd-toc">
      {headings.length > 1 && <nav aria-label="On this page"><p>On this page</p><Outline headings={headings} />
        <div className="nd-refs">
          <a href="/llms-full.txt" target="_blank" rel="noreferrer"><FileText size={15}/>Docs as text</a>
          <Link href="/ui"><CodeXml size={15}/>Component library</Link>
        </div></nav>}
    </div>
  </div>;
}
