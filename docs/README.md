# Netra docs

The same pages as [netra.arisyn.studio/docs](https://netra.arisyn.studio/docs). The site runs the interactive examples. Here they show as code.

## Get started

- [Start with Netra](index.md): Turn a streamed answer into a chart, a form or a 3D scene that people can explore right inside your app.
- [Quick start](quickstart.md): Connect a streaming model to a React app and test your first visual answer.
- [Models and keys](models.md): Use any model that streams text, with your key or your user's key.
- [Set up with a coding agent](agent.md): Hand Claude Code, Codex, Cursor or any coding agent one brief and let it wire Netra into your app.
- [Accounts and device sync](accounts.md): Sign in on a second device, restore a canvas and understand which data stays on each device.

## Netra UI

- [Netra UI](ui.md): A catalogue of components a model can compose from a small JSON tree.
- [Components](ui/components.md): Every predefined component, its props and a live JSON example.
- [Catalogue tree](ui/catalogue.md): How a model finds the right component without reading the whole catalogue.
- [Predefined layouts](ui/layouts.md): Spatial regions and complete answer templates filled with data and reusable components, with zero CSS from the model.
- [Tables](ui/tables.md): Sorting, search, pages, number formats and status badges with no code.
- [Charts](ui/charts.md): Eight chart kinds drawn as SVG with axes, legend and hover values.
- [Flowcharts](ui/flowchart.md): Card diagrams with branches, views and editing built in.
- [Flowcharts, tabs and sheets](ui/composition.md): Show the main path first, compare alternatives in place and keep optional detail one click away.
- [Forms, buttons and events](ui/forms.md): Let a component ask a follow-up question or send your app an event.
- [Use it in your app](ui/react.md): Render built-in specs, plug in your own shadcn/ui React components and stream live incremental deltas.
- [Validated React children](ui/children.md): Map a model's data to a trusted component, pass named children and keep UI state across updates.
- [HTML sandbox and API calls](ui/sandbox.md): Give an interactive widget one named operation, validate its input and keep credentials in your app.
- [Theming](ui/theming.md): The kit follows your page. Pass a theme only when you want your own colors.
- [Icons](ui/icons.md): Use any Lucide icon, or register your own SVGs.
- [Security](ui/security.md): What runs in your page, what runs in a sandbox and what you still need to check.

## OpenUI Lang

- [OpenUI Lang lessons](openui.md): A compact line format for explanations, with a validator and a React view.
- [OpenUI blocks](openui/blocks.md): Every built-in block and the arguments it takes, in order.
- [Local rules](rules.md): Skip the model when you already know the data and the layout.
- [Your components](extend.md): Register your own OpenUI blocks with a zod schema.
- [Writing good lessons](primitives.md): Put the takeaway first and place each visual beside its claim.
- [Real data](data.md): One lesson for the whole answer, with units and honest captions.
- [Styling lessons](design.md): Lessons inherit your font and text color. Override the rest with CSS variables.
- [Storage and replay](storage.md): Generate in a queue so a lesson can outlive the browser tab.

## Answers

- [Answer format](answers.md): How prose and visuals share one streamed answer.
- [Templates](templates.md): Built-in components the model fills with JSON, and your own templates.
- [Diagrams](diagrams.md): Flowcharts for architecture and pipelines, Mermaid for UML.
- [3D scenes](three.md): The model describes a scene and the engine renders it.
- [A 3D heart lesson](heart.md): Build a lesson with a beating model, a vertical circulation path and a text alternative.
- [3D motion](motion.md): Axes, units and pivots for Assembly blocks that move correctly.
- [Geometry and export](geometry.md): Build meshes from a scene description and export them.
- [Scene tools and MCP](tools.md): Let an agent create, edit, measure and export 3D scenes.

## Reliability

- [Streaming parser](parser.md): Separate Markdown, structured UI, templates and HTML in a stream you already own. This entry point works without React, a DOM or a hosted service.
- [Streaming and resume](streaming.md): How an answer survives slow models, quiet periods and dropped connections.
- [Errors](errors.md): What fails, what the reader sees and what your code receives.

## API reference

- [API overview](api.md): Every export path and what it is for.
- [netra-engine/server](api/server.md): Turn a model into a streaming answer route.
- [netra-engine/client](api/client.md): The React hook, the chat component and the views.
- [netra-engine/ui](api/ui.md): The catalogue, the renderer and the theme helpers.
- [netra-engine/openui](api/openui.md): The lesson catalogue, the reader and the React view.
- [netra-engine/agent](api/agent.md): Runs that can be watched, resumed, approved and cancelled.
- [netra-engine/stream](api/stream.md): Read and write the protocol yourself.
- [Other export paths](api/other.md): Frames, sanitizer, classifier, styles, icons, 3D, geometry, tools and math.
