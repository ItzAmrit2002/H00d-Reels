"use client";
import { useState, type KeyboardEvent, type PointerEvent } from "react";
import type { Line } from "@/lib/results";
import type { Moment } from "@/lib/youtube";
import { clock } from "./numbers";

const H = 100;

/** How many people were still watching at each moment, with the words spoken there. */
export function Retention({ curve, seconds, lines }: { curve: Moment[]; seconds: number; lines: Line[] }) {
  const [at, setAt] = useState<number | null>(null), n = curve.length;
  const top = Math.max(1, Math.ceil(Math.max(...curve.map((m) => m.watching)) * 2) / 2), y = (v: number) => H - (v / top) * H, x = (i: number) => (i / (n - 1)) * 100;
  const line = curve.map((m, i) => `${i ? "L" : "M"}${x(i).toFixed(2)} ${y(m.watching).toFixed(2)}`).join("");
  const time = (i: number) => (i / n) * seconds, said = (i: number) => lines.findLast((l) => l.from <= time(i) + seconds / n)?.text ?? "";
  const step = seconds <= 20 ? 5 : seconds <= 60 ? 10 : seconds <= 180 ? 30 : 60, ticks = Array.from({ length: Math.floor(seconds / step) + 1 }, (_, i) => i * step).filter((t) => t <= seconds * 0.94 || t === 0);
  const levels = Array.from({ length: top / 0.5 + 1 }, (_, i) => i * 0.5);
  const percent = (v: number) => `${Math.round(v * 100)}%`, last = curve[n - 1];
  const words = (i: number) => `${clock(time(i))}, ${percent(curve[i].watching)} still watching${said(i) ? `, “${said(i)}”` : ""}`;

  const point = (e: PointerEvent<HTMLDivElement>) => { const r = e.currentTarget.getBoundingClientRect(); setAt(Math.min(n - 1, Math.max(0, Math.round(((e.clientX - r.left) / r.width) * (n - 1))))); };
  const key = (e: KeyboardEvent) => {
    const to = { ArrowRight: (at ?? -1) + 1, ArrowLeft: (at ?? 1) - 1, Home: 0, End: n - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setAt(Math.min(n - 1, Math.max(0, to)));
  };
  return (
    <figure className="chart">
      <figcaption><h3>Still watching</h3><p className="quiet small">Share of viewers at each moment of the video</p></figcaption>
      <div className="readout" aria-hidden="true">
        {at === null ? <span className="quiet">Point at the line to see what was said there.</span>
          : <><strong>{percent(curve[at].watching)}</strong> <span>at {clock(time(at))}</span> <span className="quiet">{curve[at].rank > 0.5 ? "Better" : "Not better"} than most videos this long. {said(at) && `“${said(at)}”`}</span></>}
      </div>
      <div className="plot">
        <div className="levels" aria-hidden="true">{levels.map((l) => <span key={l} style={{ top: `${y(l)}%` }}>{percent(l)}</span>)}</div>
        <div className="area" role="slider" tabIndex={0} aria-label="Moment in the video" aria-valuemin={0} aria-valuemax={n - 1} aria-valuenow={at ?? 0} aria-valuetext={words(at ?? 0)}
          onPointerMove={point} onPointerDown={point} onPointerLeave={(e) => { if (e.pointerType === "mouse") setAt(null); }} onKeyDown={key} onFocus={(e) => { if (e.currentTarget.matches(":focus-visible")) setAt(at ?? 0); }} onBlur={() => setAt(null)}>
          <svg viewBox={`0 0 100 ${H}`} preserveAspectRatio="none" aria-hidden="true">
            {levels.map((l) => <line key={l} className="grid" x1="0" x2="100" y1={y(l)} y2={y(l)} />)}
            <path className="wash" d={`${line}L100 ${H}L0 ${H}Z`} />
            <path className="line" d={line} />
            {at !== null && <line className="cross" x1={x(at)} x2={x(at)} y1="0" y2={H} />}
          </svg>
          <span className="dot" style={{ left: `${x(at ?? n - 1)}%`, top: `${y(curve[at ?? n - 1].watching)}%` }} />
          {at === null && <span className="end" style={{ top: `${y(last.watching)}%` }}>{percent(last.watching)}</span>}
        </div>
        <div className="times" aria-hidden="true">{ticks.map((t) => <span key={t} style={{ left: `${(t / seconds) * 100}%` }}>{clock(t)}</span>)}</div>
      </div>
    </figure>
  );
}
