"use client";

import React from "react";

export function LiveShiftTimer({
  state,
  baseCompletedWorkMs,
  activeWorkSegmentStartMs,
  initialWorkMs,
}: {
  state: "NOT_STARTED" | "WORKING" | "ON_BREAK" | "COMPLETED";
  baseCompletedWorkMs: number;
  activeWorkSegmentStartMs: number | null;
  initialWorkMs: number;
}) {
  const [elapsedMs, setElapsedMs] = React.useState(initialWorkMs);

  React.useEffect(() => {
    setElapsedMs(initialWorkMs);
    if (state !== "WORKING" || !activeWorkSegmentStartMs) {
      return;
    }
    const tick = () => {
      setElapsedMs(baseCompletedWorkMs + Math.max(0, Date.now() - activeWorkSegmentStartMs));
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [state, baseCompletedWorkMs, activeWorkSegmentStartMs, initialWorkMs]);

  const totalSec = Math.max(0, Math.floor(elapsedMs / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  return (
    <span className="font-mono-num font-semibold tracking-tight">
      {String(hrs).padStart(2, "0")}:{String(mins).padStart(2, "0")}:{String(secs).padStart(2, "0")}
    </span>
  );
}
