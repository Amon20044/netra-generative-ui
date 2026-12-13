/** One source of truth for the site's search, answer-engine (AEO) and generative-engine (GEO) metadata. */
export const SITE_URL = "https://netra.arisyn.studio"; // switch to the custom domain once it is attached
export const SITE_NAME = "Netra";
export const TAGLINE = "Generative UI that explains";
export const DESCRIPTION =
  "Netra is an open-source generative UI library for interactive AI answers. Stream explanations with charts, diagrams, quizzes and 3D models. Explore the OpenUI Lang developer preview.";

export interface Faq { q: string; a: string }

/** Written as direct, self-contained answers: they are shown on the page AND emitted as FAQPage structured data. */
export const FAQ: Faq[] = [
  { q: "What does Netra do?", a: "Netra turns an AI answer into something you can see and use. When a chart, a table, a diagram or a small tool explains better than words, the answer includes one, and it shows up while the answer is still arriving. A quick question still gets a short reply in plain text." },
  { q: "Which models work with it?", a: "Any model that streams text. You give Netra a function that returns the model's words as they arrive, so hosted models and ones you run yourself work the same way. The demo on this site uses a free shared model, and you can add your own key at any time." },
  { q: "Do I have to build a component library first?", a: "No. Netra comes with cards, tables, charts, tabs, forms, timelines and flowcharts, and the model puts them together to fit each question. You can add your own components, match your colors and fonts, or let the model write a custom visual when nothing in the set fits." },
  { q: "How do generated interfaces stay safe?", a: "Scripts are off unless you turn them on. Custom visuals run in a sandboxed frame that cannot read your page, cookies or storage, and the built-in components render from checked data instead of raw code. One limit today: scripted 2D visuals are not yet fully blocked from making network requests, so review that before you enable scripts." },
  { q: "Is the visual check automatic?", a: "It is optional. When you turn it on, each custom visual is opened in a hidden browser at desktop and phone width and its controls are tried. A fix is kept only if it tests better than the version before. It costs extra model calls and time, and it checks layout and controls, not whether the facts are right." },
  { q: "Can it show things in 3D?", a: "Yes, and it is still experimental. Netra builds machines, molecules, organs and math surfaces part by part, and you can turn, zoom and edit them. Complex or unusual shapes can come out wrong, so treat 3D as a preview for now." },
  { q: "Is it ready for production?", a: "Netra is in beta. The package is MIT licensed, written in TypeScript and has no runtime dependencies of its own. Pin the version you test, keep scripts off until you need them and read the changelog before you upgrade." },
];

export function jsonLd() {
  return [
    {
      "@context": "https://schema.org",
      "@type": "SoftwareSourceCode",
      name: "netra-engine",
      alternateName: SITE_NAME,
      description: DESCRIPTION,
      url: SITE_URL,
      codeRepository: "https://github.com/Amon20044/netra-generative-ui",
      sameAs: ["https://www.npmjs.com/package/netra-engine", "https://github.com/Amon20044/netra-generative-ui"],
      programmingLanguage: ["TypeScript", "JavaScript"],
      runtimePlatform: "Node.js, browsers, Cloudflare Workers",
      license: "https://opensource.org/license/mit",
      applicationCategory: "DeveloperApplication",
      keywords: "generative UI, LLM, streaming, Three.js, WebGPU, KaTeX, education, AI agents, React",
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    },
    {
      "@context": "https://schema.org",
      "@type": "HowTo",
      name: "Add generative UI to an app with netra-engine",
      step: [
        { "@type": "HowToStep", name: "Install", text: "npm install netra-engine" },
        { "@type": "HowToStep", name: "Add the route", text: "export const POST = createArtifactRoute({ options: { generateTextStream, allowScripts: true } }) from netra-engine/server." },
        { "@type": "HowToStep", name: "Render the chat", text: "Render <ArtifactChat endpoint=\"/api/chat\" /> from netra-engine/client." },
      ],
    },
  ];
}
