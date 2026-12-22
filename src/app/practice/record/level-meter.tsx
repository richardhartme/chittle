"use client";

/** A live input level for the microphone, so a muted or wrong input shows up before recording. */
export function LevelMeter({ level, compact = false }: { level: number; compact?: boolean }) {
  const meter = (
    <div
      className={compact ? "level-meter level-meter-compact" : "level-meter"}
      role="meter"
      aria-label="Microphone level"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={level}
    >
      <div className="level-meter-fill" style={{ width: `${level}%` }} />
    </div>
  );

  if (compact) {
    return (
      <div className="level-meter-inline">
        <span className="level-meter-label" aria-hidden="true">
          Mic
        </span>
        {meter}
      </div>
    );
  }

  return (
    <div className="stack">
      <p className="muted">Microphone ready. Say something to check the level.</p>
      {meter}
    </div>
  );
}
