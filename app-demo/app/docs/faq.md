## Frequently asked questions

### What is netra-engine?
An open source (MIT) generative UI library for AI apps. A model streams text, and the package turns it into prose, charts, tables, flowcharts, forms and 3D scenes.

### How do I install it?
Run `npm install netra-engine`, add a route with `createArtifactRoute` from `netra-engine/server` and render `<ArtifactChat endpoint="/api/chat" />` from `netra-engine/client`. It has no runtime dependencies and works with any model that streams text.

### Does the model write Three.js code?
No. It writes a small JSON scene description and the engine renders it.

### Is it safe to render what a model writes?
Predefined UI is built by the library from data, with every value escaped. Custom code runs in a sandboxed frame without same origin access. You still need sign in and rate limits on your own routes, and you should check action payloads before you act on them.

### Which models does the demo use?
The demo uses OpenCode Go models with DeepSeek V4.1 Flash as the default, plus OpenCode's free models. You can also bring your own key for OpenCode Go, Anthropic, OpenAI, Google, DeepSeek, OpenRouter, Groq or a compatible server.
