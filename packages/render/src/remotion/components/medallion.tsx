const segmenter = new Intl.Segmenter("hi", { granularity: "grapheme" });

/** First and last initials, in whole written letters. */
export const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter((_, i, a) => i === 0 || i === a.length - 1)
    .map((w) => segmenter.segment(w)[Symbol.iterator]().next().value?.segment)
    .join("")
    .toUpperCase();

/** The engine-turned seal a person's initials sit in. A person is never drawn as a face. */
export function Medallion({
  x,
  y,
  d,
  turn,
  progress,
  color,
  petals = 96,
}: {
  x: number;
  y: number;
  d: number;
  turn: number;
  progress: number;
  color: string;
  petals?: number;
}) {
  return (
    <g
      transform={`translate(${x} ${y}) rotate(${turn + (progress - 1) * 30}) scale(${(d / 400) * (0.88 + progress * 0.12)})`}
      stroke={color}
      fill="none"
    >
      <circle r="198" strokeWidth="3" />
      <circle r="188" strokeWidth="2" />
      {Array.from({ length: petals }, (_, i) => (
        <path
          key={i}
          d="M-5 187 Q0 143 5 187"
          transform={`rotate(${(i * 360) / petals})`}
          strokeWidth="1.6"
        />
      ))}
      <circle r="160" strokeWidth="5" />
      <circle r="150" strokeWidth="2" strokeDasharray="2 5" />
      {[-1, 1].map((n) => (
        <path
          key={n}
          d="M0 -13L7 0 0 13 -7 0Z"
          transform={`translate(0 ${n * 113})`}
          fill={color}
        />
      ))}
    </g>
  );
}
