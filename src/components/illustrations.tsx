import type { CSSProperties, ReactNode } from "react";

// Chittle's drawings. They're decorative, so each is hidden from assistive technology, except a Scene, which has a label.

/** A speech bubble's outline, in a 120 by 120 box, with its tail at the bottom left. */
const BUBBLES = {
  round: "M60 10A44 44 0 1 1 46 95.7L22 112 28 84.2A44 44 0 0 1 60 10Z",
  square: "M28 12h64a16 16 0 0 1 16 16v50a16 16 0 0 1-16 16H58l-22 18V94h-8a16 16 0 0 1-16-16V28a16 16 0 0 1 16-16Z",
  wide: "M38 20h44a34 34 0 0 1 0 68H62l-22 20V88h-2a34 34 0 0 1 0-68Z",
} as const;

const MOUTHS = {
  smile: <path d="M46 66q14 14 28 0" />,
  flat: <path d="M50 70h20" />,
  wry: <path d="M48 71q14 2 24-7" />,
  open: <ellipse cx="60" cy="70" rx="6" ry="8" fill="currentColor" />,
  talking: <path d="M44 63h32a16 16 0 0 1-32 0Z" fill="currentColor" />,
} as const;

type BubbleProps = {
  shape: keyof typeof BUBBLES;
  mouth: keyof typeof MOUTHS;
  /** The bubble's colour, as a CSS value. */
  fill: string;
  /** Which way the eyes look. */
  look?: "left" | "right" | "center";
  /** Puts the tail at the bottom right. */
  flip?: boolean;
  glasses?: boolean;
  raisedBrow?: boolean;
  /** Draws the eyes closed mid-blink. */
  blinking?: boolean;
  /** The outline's width, for drawing the bubble small. */
  outline?: number;
};

/** One of the interview panel: Chittle's speech bubble with a face. */
export function Bubble({
  shape,
  mouth,
  fill,
  look = "right",
  flip,
  glasses,
  raisedBrow,
  blinking,
  outline = 3,
}: BubbleProps) {
  const gaze = look === "center" ? 0 : look === "right" ? 3 : -3;
  return (
    <svg className="bubble" viewBox="0 0 120 120" aria-hidden="true">
      <path
        d={BUBBLES[shape]}
        transform={flip ? "matrix(-1 0 0 1 120 0)" : undefined}
        style={{ fill }}
        stroke="currentColor"
        strokeWidth={outline}
        strokeLinejoin="round"
      />
      <g fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
        {[46, 74].map((x) => (
          <g key={x}>
            {blinking ? (
              <>
                {glasses && <circle cx={x} cy="47" r={11} fill="#fff" strokeWidth={3.5} />}
                <path d={glasses ? `M${x - 5} 48q5 3 10 0` : `M${x - 6} 48q6 4 12 0`} strokeWidth={glasses ? 3 : 3.5} />
              </>
            ) : (
              <>
                <circle cx={x} cy="47" r={glasses ? 11 : 8.5} fill="#fff" strokeWidth={glasses ? 3.5 : 2.5} />
                <circle cx={x + gaze} cy="48" r="4" fill="currentColor" stroke="none" />
              </>
            )}
          </g>
        ))}
        {glasses && <path d="M57 46h6" />}
        {raisedBrow && <path d="M66 31q8-6 16 0" />}
        {MOUTHS[mouth]}
      </g>
    </svg>
  );
}

/** Chittle's mark, beside its name in the header. `src/app/icon.svg` and the other icon files are the same drawing. */
export function BrandMark() {
  return (
    <span className="brand-mark">
      <Bubble shape="round" mouth="talking" fill="var(--pop-sun)" glasses outline={5} />
    </span>
  );
}

const SCRIBBLES = {
  loops: {
    viewBox: "0 0 220 130",
    d: "M4 96C34 20 92 8 88 48S30 92 46 52 126 2 138 44s-44 56-34 14S176-2 190 40s-22 74-6 86",
  },
  wave: { viewBox: "0 0 220 90", d: "M4 60C28 8 50 8 62 44s30 40 48 4 34-40 48-6 30 36 58-8" },
  spring: {
    viewBox: "0 0 200 80",
    d: "M4 62c30 0 40-54 20-54S22 64 52 64 92 8 72 8s-2 56 28 56 40-56 20-56-2 56 28 56 34-30 48-44",
  },
} as const;

/** A loose pen line for the corner of a colour panel. */
export function Scribble({ kind, className }: { kind: keyof typeof SCRIBBLES; className: string }) {
  const { viewBox, d } = SCRIBBLES[kind];
  return (
    <svg className={`scribble ${className}`} viewBox={viewBox} aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const WAVEFORM = [
  18, 34, 52, 30, 64, 88, 58, 40, 72, 96, 70, 44, 26, 12, 10, 30, 56, 80, 62, 90, 74, 48, 34, 60, 84, 52, 28, 16, 38,
  66, 46, 22,
];

/** A recording's waveform, with the part still to come drawn faint. */
export function Waveform({ played }: { played: number }) {
  return (
    <div className="waveform" aria-hidden="true">
      {WAVEFORM.map((height, index) => (
        <span
          key={index}
          className={index / WAVEFORM.length < played ? "played" : undefined}
          style={{ "--height": `${height}%` } as CSSProperties}
        />
      ))}
    </div>
  );
}

/** A flat colour panel with a picture on it. `label` describes the picture, whose own text is then not read out. */
export function Scene({ className, label, children }: { className: string; label: string; children: ReactNode }) {
  return (
    <div className={`scene panel ${className}`} role="img" aria-label={label}>
      {children}
    </div>
  );
}
