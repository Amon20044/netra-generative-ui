export function expects3D(question:string) {
  return !/\b(no 3d|without 3d|2d only|text only)\b/i.test(question) &&
    /\b(3[ -]?d|assembly|modelling|modeling|extrude|lathe|orthographic|axle|perspective|mesh(?:es)?|sweep|loft|geometry|cad|rotor|turbine|jet engine|gearbox|gears?|locomotive|steam train|train|exploded view|model of)\b/i.test(question);
}
