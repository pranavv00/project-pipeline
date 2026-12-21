export type Activation = "relu" | "sigmoid" | "tanh";
/** weights[l][to][from] joins layer l to layer l + 1. */
export type NetWeights = readonly (readonly (readonly number[])[])[];

const ACTIVATIONS: Record<Activation, (x: number) => number> = {
  relu: (x) => Math.max(0, x),
  sigmoid: (x) => 1 / (1 + Math.exp(-x)),
  tanh: Math.tanh,
};

/** Push inputs through every layer. Returns the value of each unit, inputs included. */
export function forwardPass(
  inputs: readonly number[],
  weights: NetWeights,
  activation: Activation,
): number[][] {
  const f = ACTIVATIONS[activation];
  const values = [[...inputs]];
  for (const layer of weights)
    values.push(layer.map((row) => f(row.reduce((sum, w, i) => sum + w * values.at(-1)![i]!, 0))));
  return values;
}

/** Repeatable weights between -1 and 1 for a net whose exact weights do not matter to the story. */
export function exampleWeights(layers: readonly number[], seed: number): number[][][] {
  // mulberry32: a small generator with the same output on every machine.
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  return layers
    .slice(1)
    .map((to, l) =>
      Array.from({ length: to }, () =>
        Array.from({ length: layers[l]! }, () => Math.round((next() * 2 - 1) * 100) / 100),
      ),
    );
}
