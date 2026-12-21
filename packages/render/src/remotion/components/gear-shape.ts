/** The outline of a gear centred on 0,0 with a tooth pointing along the x axis. `m` is the pitch radius over the teeth. */
export function gearOutline(teeth: number, m: number): string {
  const pitch = teeth * m;
  // Neighbouring gears share a pitch circle, so each tooth reaches as far out as its gap goes in.
  const [root, tip] = [pitch - 1.15 * m * 1.5, pitch + m * 1.5];
  const step = (2 * Math.PI) / teeth;
  const at = (r: number, a: number) =>
    `${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a)).toFixed(2)}`;
  const points: string[] = [];
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    points.push(
      at(root, a - step * 0.31),
      at(pitch, a - step * 0.235),
      at(tip, a - step * 0.12),
      at(tip, a + step * 0.12),
      at(pitch, a + step * 0.235),
      at(root, a + step * 0.31),
    );
  }
  return `M${points.join("L")}Z`;
}
/** Openings between the spokes, as one path to cut out of the outline. */
export function gearWindows(teeth: number, m: number): string {
  const pitch = teeth * m;
  const [inner, outer] = [pitch * 0.34, pitch * 0.76];
  if (outer - inner < 22) return "";
  const spokes = pitch > 190 ? 6 : pitch > 100 ? 5 : 4;
  const step = (2 * Math.PI) / spokes;
  const p = (r: number, a: number) => `${r * Math.cos(a)} ${r * Math.sin(a)}`;
  return Array.from({ length: spokes }, (_, i) => {
    const a = i * step;
    const [near, far] = [step * 0.2, step * 0.11];
    return `M${p(inner, a + near)}A${inner} ${inner} 0 0 1 ${p(inner, a + step - near)}L${p(outer, a + step - far)}A${outer} ${outer} 0 0 0 ${p(outer, a + far)}Z`;
  }).join("");
}
