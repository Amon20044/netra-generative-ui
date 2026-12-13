import { UI_BRANCHES, UI_COMPONENTS, UI_EXAMPLES, UI_LAYOUTS, UI_RECIPES, uiRead } from 'netra-engine/ui';
import { NetraUiStyles } from '../components/UiClient';
import { EXAMPLES } from './examples';
import { UiGallery } from './UiGallery';

export const metadata = {
  title: 'Netra UI · the component catalogue for intelligent UI',
  description: 'Predefined components and layouts a model fills with data, plus sandboxed custom code. Themed, responsive and interactive.',
};

export default function UiPage() {
  const examples = EXAMPLES.map((e) => ({ ...e, json: JSON.stringify(e.spec, null, 2) }));
  const docs = new Map(UI_COMPONENTS.map((c) => [c.name, c]));
  const layouts = UI_LAYOUTS.map((l) => ({ name: l.name, use: l.use, sig: l.slots }));
  // the catalogue tree as the model walks it: branch, then each component with its inputs and a live example
  const branches = UI_BRANCHES.map((b) => ({
    id: b.id,
    title: b.title,
    when: b.when,
    items: b.components.map((name) => ({ name, use: docs.get(name)?.use ?? '', props: docs.get(name)?.props, sig: uiRead(name).split('\n')[0] ?? name, example: UI_EXAMPLES[name] ?? null })),
  }));
  const recipes = UI_RECIPES.map((r) => ({ name: r.name, title: r.title, when: r.when, tree: r.tree }));
  return (
    <>
      <NetraUiStyles />
      <UiGallery examples={examples} layouts={layouts} branches={branches} recipes={recipes} />
    </>
  );
}
