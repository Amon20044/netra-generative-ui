# Quality gates

A scene is done when every gate passes. Gates 2 and 3 are measured by the engine, not judged by eye.

1. **Inventory complete**: every part that makes the thing recognisable, with its count and arrangement, is a part, an operation or a material.
2. **Nothing lost**: `normalizeScene3DReport(spec).repairs` has no `"lost"` entry. A lost entry is input the engine could not draw as written, and its message says what to change.
3. **Checker clean**: `inspectScene(normalizeScene3D(spec)).issues` has nothing above `"info"`, or each remaining issue is intended and you can say why in one line.
4. **Stable**: normalizing the normalized scene changes nothing.
5. **Within limits**: under `MAX_PARTS` after operations (going over is an error, never a cut). `height` between 240 and 560.
6. **Readable**: one short label per important group, 3 words at most. Groups have distinct colours. The key part is big enough to see at the default view.
7. **Explained**: 3 to 6 steps. Each `focus` names a real group. Each text is 12 to 30 words. An `explode` for assemblies, a `formula` where a law applies.
8. **Moving parts move** about the right pivot: blades and wheels turn on their axle, doors swing on their hinge, flows travel. Nothing moves without a reason.
9. **Accessible**: the prose repeats the essential explanation. With animation off, nothing important is lost.
10. **Safe**: no URLs, code or markup in strings. Colours are material names or `#rrggbb`.
