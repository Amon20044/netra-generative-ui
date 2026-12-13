/** The origin is on the rolling surface directly beneath the middle of the axle.
 * Travel is along X, Y is up, gauge measures tread centres along Z. */
export function wheelset(id: string, origin: number[], radius: number, gauge: number, velocity = 0) {
  if (origin.length !== 3 || ![...origin, radius, gauge, velocity].every(Number.isFinite) || radius <= 0 || gauge <= 0)
    throw new RangeError("A wheelset needs a finite contact point, positive radius and gauge.");
  const [x, surface, z] = origin as [number, number, number];
  const y = surface + radius, width = Math.min(gauge * .22, radius * .38);
  const shaft = radius * .17;
  const parts: Array<Record<string, unknown>> = [
    { id: id + "-axle", group: "axles", type: "cylinder", pos: [x, y, z], size: [shaft, shaft, gauge], rot: [90, 0, 0], material: "metal" },
  ];
  for (const side of [1, -1]) {
    const name = side > 0 ? id : id + "-far";
    const cz = z + side * gauge / 2, pivot = [x, y, cz];
    const anim = velocity ? { type: "spin", axis: "z", speed: -velocity / radius, pivot } : undefined;
    const disc = { type: "cylinder", rot: [90, 0, 0], group: "wheels", anim };
    parts.push(
      { ...disc, id: name, size: [radius, radius, width], pos: pivot, color: "#353e50", material: "metal" },
      { ...disc, id: name + "-face", group: "faces", anim: undefined, size: [radius * .84, radius * .84, width * .12], pos: [x, y, cz + side * width * .55], color: "#be4238" },
      { ...disc, id: name + "-pin", group: "faces", size: [shaft, shaft, width * .22], pos: [x, y + radius * .47, cz + side * width * .7], color: "#f3ca7d", material: "metal" },
    );
  }
  return parts;
}
