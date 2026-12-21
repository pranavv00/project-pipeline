import { fitSingleLine, reelFontCss } from "../fonts";
import { absolute, back, cream, navy, progress, Sticker, strip, wipe } from "./paper";

/** A clock hand sweeps 300 degrees over the beat. */
export function Clock({ elapsed, t }: { elapsed: number; t: number }) {
  return (
    <Sticker left={720} size={230} angle={-5} bg="#fffdf6" elapsed={elapsed}>
      <svg
        width="190"
        height="190"
        viewBox="0 0 100 100"
        fill="none"
        stroke={navy}
        strokeWidth="5"
        strokeLinecap="round"
      >
        <circle cx="50" cy="50" r="42" />
        <path d="M50 14v8M50 78v8M14 50h8M78 50h8M50 50V30" />
        <path d="M50 50H72" transform={`rotate(${300 * t} 50 50)`} />
        <circle cx="50" cy="50" r="3" fill={navy} />
      </svg>
    </Sticker>
  );
}

function bounce(t: number) {
  if (t < 1 / 2.75) return 7.5625 * t * t;
  if (t < 2 / 2.75) return 7.5625 * (t - 1.5 / 2.75) ** 2 + 0.75;
  if (t < 2.5 / 2.75) return 7.5625 * (t - 2.25 / 2.75) ** 2 + 0.9375;
  return 7.5625 * (t - 2.625 / 2.75) ** 2 + 0.984375;
}

/** Illustrative route only. The chip quotes the actual concept word. */
export function MapCard({ elapsed, place }: { elapsed: number; place: string }) {
  const t = back(progress(elapsed, 450), 1.2);
  const route = wipe(progress(elapsed - 300, 600));
  const pin = bounce(progress(elapsed - 850, 300));
  const chip = back(progress(elapsed - 1000, 220), 1.6);
  return (
    <>
      <div
        style={{
          ...absolute,
          left: 560,
          top: 40,
          background: "#a8d3d6",
          border: "10px solid " + cream,
          boxShadow: "4px 8px 0 rgba(60,44,20,.2)",
          width: 340,
          height: 280,
          boxSizing: "content-box",
          opacity: t,
          transform: `translateY(${60 * (1 - t)}px) rotate(${12 - 8 * t}deg)`,
        }}
      >
        <svg width="340" height="280" viewBox="0 0 340 280">
          <path
            d="M-10 60C40 30 90 50 120 90C150 130 110 170 140 210C170 250 240 230 260 270L-10 290ZM230 -10C250 40 300 50 350 40L350 -10Z"
            fill="#ecdcb8"
            stroke="#c9b58b"
            strokeWidth="3"
          />
          <path
            d="M60 200C120 120 200 140 270 60"
            fill="none"
            stroke={navy}
            strokeWidth="6"
            strokeDasharray="10 12"
            strokeLinecap="round"
            style={{ clipPath: `inset(0 ${100 * (1 - route)}% 0 0)` }}
          />
          <g opacity={pin} transform={`translate(248 ${4 - 40 * (1 - pin)})`}>
            <path d="M23 60C10 40 3 30 3 21A20 20 0 0 1 43 21C43 30 36 40 23 60Z" fill={navy} />
            <circle cx="23" cy="21" r="7" fill={cream} />
          </g>
        </svg>
      </div>
      <div
        style={{
          ...strip,
          ...reelFontCss("mono", 500),
          left: 532,
          top: 350,
          background: navy,
          color: cream,
          fontSize: fitSingleLine(place, "mono", 500, 260, 40, 24),
          opacity: chip,
          transform: `scaleX(${0.2 + 0.8 * chip})`,
        }}
      >
        {place}
      </div>
    </>
  );
}

/** Connect the two planned concepts as the second one is spoken. */
export function Pair({
  first,
  second,
  elapsed,
  firstElapsed,
  secondElapsed,
  bg,
}: {
  first: string;
  second: string;
  elapsed: number;
  firstElapsed: number;
  secondElapsed: number;
  bg: string;
}) {
  const t = wipe(progress(Math.min(elapsed - 200, secondElapsed + 500), 500));
  return (
    <>
      <Sticker
        left={70}
        top={60}
        bg={navy}
        angle={-6}
        elapsed={Math.min(elapsed - 50, firstElapsed + 50)}
        square
        icon={first}
      />
      <svg
        width="330"
        height="120"
        style={{
          ...absolute,
          left: 310,
          top: 90,
          clipPath: `inset(-20% ${100 - 110 * t}% -20% 0)`,
        }}
        fill="none"
        stroke={navy}
        strokeWidth="7"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M6 84C90 10 220 6 300 60" strokeDasharray="4 20" />
        <path d="M270 34L304 62L262 76" />
      </svg>
      <Sticker
        left={672}
        top={50}
        size={240}
        bg={bg}
        angle={8}
        elapsed={Math.min(elapsed - 300, secondElapsed + 20)}
        icon={second}
      />
    </>
  );
}

/** Checkmark rays for a positive verdict. */
export function Rays({ elapsed, left }: { elapsed: number; left: number }) {
  const t = back(progress(elapsed, 500), 1.6);
  return (
    <svg
      width="360"
      height="360"
      viewBox="0 0 420 420"
      style={{
        ...absolute,
        left: left - 70,
        top: -30,
        opacity: t,
        transform: `scale(${0.5 + 0.5 * t}) rotate(${-30 * (1 - t)}deg)`,
      }}
    >
      <path
        stroke={navy}
        strokeWidth="7"
        strokeLinecap="round"
        strokeDasharray="3 16"
        d="M210 36V4M210 416v-32M36 210H4M416 210h-32M87 87 64 64M333 87l23-23M87 333l-23 23M333 333l23 23"
      />
    </svg>
  );
}
