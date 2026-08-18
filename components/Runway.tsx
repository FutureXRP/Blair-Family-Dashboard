"use client";

import { useEffect, useState } from "react";

// Today's runway: one shared time axis, 6 AM to 10 PM, one lane per person,
// a live now-needle. School/work/church render as dashed outlines (fixed and
// uninteresting); games and appointments render as solid color blocks.
// Overlapping driver assignments render as a shaded column across all lanes —
// that column is the 4:45 PM scramble, surfaced at 7 AM.

export const DAY_START_MIN = 6 * 60;
export const DAY_END_MIN = 22 * 60;
const SPAN = DAY_END_MIN - DAY_START_MIN;

export interface RunwayBlock {
  id: string;
  title: string;
  startMin: number; // minutes past local midnight, family timezone
  endMin: number;
  solid: boolean;
  color: string;
}

export interface RunwayLane {
  memberId: string;
  name: string;
  color: string;
  blocks: RunwayBlock[];
}

export interface DriverColumn {
  startMin: number;
  endMin: number;
}

function pct(min: number): number {
  return ((Math.min(Math.max(min, DAY_START_MIN), DAY_END_MIN) - DAY_START_MIN) / SPAN) * 100;
}

function nowMinutesInZone(timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  let h = 0;
  let m = 0;
  for (const p of parts) {
    if (p.type === "hour") h = parseInt(p.value, 10) % 24;
    if (p.type === "minute") m = parseInt(p.value, 10);
  }
  return h * 60 + m;
}

export default function Runway({
  lanes,
  driverColumns,
  timeZone,
}: {
  lanes: RunwayLane[];
  driverColumns: DriverColumn[];
  timeZone: string;
}) {
  const [nowMin, setNowMin] = useState<number | null>(null);

  useEffect(() => {
    const update = () => setNowMin(nowMinutesInZone(timeZone));
    update();
    const t = setInterval(update, 60 * 1000);
    return () => clearInterval(t);
  }, [timeZone]);

  const hours = [];
  for (let h = 6; h <= 22; h += 2) {
    hours.push(h <= 12 ? `${h === 12 ? "12P" : h + "A"}` : `${h - 12}P`);
  }

  return (
    <div className="runway">
      <div className="runway-inner">
        <div className="runway-hours">
          {hours.map((label) => (
            <span key={label}>{label}</span>
          ))}
        </div>
        <div style={{ position: "relative" }}>
          {driverColumns.map((c, i) => (
            <div
              key={i}
              className="runway-driver-col"
              style={{ left: `calc(88px + (100% - 88px) * ${pct(c.startMin) / 100})`, width: `calc((100% - 88px) * ${(pct(c.endMin) - pct(c.startMin)) / 100})` }}
              title="Driver overlap"
            />
          ))}
          {nowMin !== null && nowMin >= DAY_START_MIN && nowMin <= DAY_END_MIN && (
            <div
              className="runway-needle"
              style={{ left: `calc(88px + (100% - 88px) * ${pct(nowMin) / 100})` }}
              aria-label="now"
            />
          )}
          {lanes.map((lane) => (
            <div className="runway-lane" key={lane.memberId}>
              <span className="lane-name">
                <span className="dot" style={{ background: lane.color, width: 10, height: 10, borderRadius: "50%", display: "inline-block" }} />
                {lane.name}
              </span>
              <span className="lane-track">
                {lane.blocks.map((b) => (
                  <span
                    key={b.id}
                    className={`runway-block${b.solid ? "" : " outline"}`}
                    style={{
                      left: `${pct(b.startMin)}%`,
                      width: `${Math.max(pct(b.endMin) - pct(b.startMin), 1.5)}%`,
                      background: b.color,
                    }}
                    title={b.title}
                  >
                    {b.title}
                  </span>
                ))}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
