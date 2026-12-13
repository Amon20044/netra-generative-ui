# Quality gates

A scene is not done until every gate passes.

1. **Inventory complete**: every identity-defining part, its count and arrangement is a part, an op, or a material.
2. **Deterministic**: `normalizeScene3D` returns a scene; normalizing the result changes nothing.
3. **Bounded**: ≤ 80 parts after ops; object within ~8 units; height 240–560.
4. **Readable**: ≤ 12 labels (callout mode for ≥ 5), each ≤ 3 words; groups have distinct colours; the key part is at least 1/10 of the object's height.
5. **Explained**: 3–6 steps; each `focus` is a real group; text 12–30 words; at least one `explode` for assemblies; a `formula` where a law applies.
6. **Moving parts move**: blades/wheels spin about the right pivot; flows `travel`; nothing animates without meaning.
7. **Accessible**: the prose repeats the essential explanation; respect `animation: "off"` (no `autoRotate`, no steps playback is needed).
8. **Safe**: no URLs, code, or markup in strings; colours hex or preset.
