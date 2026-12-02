"use client";

// The Buying reports' and dashboard's charts (the final Buying audit, 30-11-2026), as Frappe Charts drew them above
// a report: a line (Purchase Order Trends), bars, stacked bars (Items to Order and Receive) or a donut (Purchase
// Order Analysis). Plain SVG and boxes; each mark's value shows on hover or focus; every figure is in the table too.

import { useState } from "react";
import { formatNumber } from "@/lib/purchase/format";

/** Frappe's chart colours, in its order. */
const COLOURS = ["#2490ef", "#743ee2", "#ff5858", "#ffa00a", "#28a745", "#5e64ff", "#feef72"];

export interface ChartSeries {
  name: string;
  values: number[];
}

function ticks(max: number, count = 4): number[] {
  if (max <= 0) return [0];
  const raw = max / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? 10 * pow;
  const out: number[] = [];
  for (let v = 0; v <= max + step * 0.999; v += step) out.push(Number(v.toFixed(6)));
  return out;
}

const short = (v: number) => (Math.abs(v) >= 1e7 ? `${formatNumber(v / 1e7, 1)} Cr` : Math.abs(v) >= 1e5 ? `${formatNumber(v / 1e5, 1)} L` : formatNumber(v, 0));

export function BuyingChart({ title, type, labels, series, height = 192 }: { title: string; type: "bar" | "stacked" | "line" | "donut"; labels: string[]; series: ChartSeries[]; height?: number }) {
  const [active, setActive] = useState<number | null>(null);
  if (!labels.length || !series.length) return null;
  if (type === "donut") return <Donut title={title} labels={labels} values={series[0].values} />;
  const sums = labels.map((_, i) => (type === "stacked" ? series.reduce((a, s) => a + Math.max(0, s.values[i] ?? 0), 0) : Math.max(...series.map((s) => s.values[i] ?? 0))));
  const axis = ticks(Math.max(0, ...sums));
  const top = axis[axis.length - 1] || 1;
  const n = labels.length;
  return (
    <figure className="border-b border-gray-200 px-4 py-4" aria-label={title}>
      <figcaption className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] font-medium text-gray-700">
        {title}
        {series.length > 1 &&
          series.map((s, k) => (
            <span key={s.name} className="inline-flex items-center gap-1 text-[12px] font-normal text-gray-600">
              <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: COLOURS[k % COLOURS.length] }} />
              {s.name}
            </span>
          ))}
      </figcaption>
      <div className="flex gap-2">
        <div className="relative w-14 shrink-0 text-right text-[11px] text-gray-500" style={{ height }} aria-hidden>
          {axis.map((t) => (
            <span key={t} className="absolute right-0" style={{ bottom: `${(t / top) * 100}%`, transform: "translateY(50%)" }}>
              {short(t)}
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative" style={{ height }}>
            {axis.map((t) => (
              <div key={t} className="absolute inset-x-0 border-t border-gray-200" style={{ bottom: `${(t / top) * 100}%` }} aria-hidden />
            ))}
            {type === "line" ? (
              <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox={`0 0 ${n * 10} 100`} preserveAspectRatio="none" aria-hidden>
                {series.map((s, k) => (
                  <polyline
                    key={s.name}
                    fill="none"
                    stroke={COLOURS[k % COLOURS.length]}
                    strokeWidth={2}
                    vectorEffect="non-scaling-stroke"
                    points={s.values.map((v, i) => `${i * 10 + 5},${100 - (Math.max(0, v) / top) * 100}`).join(" ")}
                  />
                ))}
              </svg>
            ) : null}
            <div className="absolute inset-0 flex items-end">
              {labels.map((label, i) => (
                <div
                  key={`${label}-${i}`}
                  className="relative flex h-full flex-1 items-end justify-center gap-px outline-none"
                  tabIndex={0}
                  role="img"
                  aria-label={`${label}: ${series.map((s) => `${s.name} ${formatNumber(s.values[i] ?? 0, 2)}`).join(", ")}`}
                  onMouseEnter={() => setActive(i)}
                  onMouseLeave={() => setActive(null)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                >
                  {type === "bar" &&
                    series.map((s, k) => (
                      <div key={s.name} className="w-full max-w-[24px] rounded-t-[4px]" style={{ height: `${(Math.max(0, s.values[i] ?? 0) / top) * 100}%`, background: COLOURS[k % COLOURS.length], opacity: active === null || active === i ? 1 : 0.55 }} />
                    ))}
                  {type === "stacked" && (
                    <div className="flex w-full max-w-[24px] flex-col-reverse" style={{ height: `${(sums[i] / top) * 100}%`, opacity: active === null || active === i ? 1 : 0.55 }}>
                      {series.map((s, k) => (
                        <div key={s.name} style={{ flexGrow: Math.max(0, s.values[i] ?? 0), background: COLOURS[k % COLOURS.length] }} />
                      ))}
                    </div>
                  )}
                  {active === i && (
                    <div className="pointer-events-none absolute bottom-full z-10 mb-1 whitespace-nowrap rounded bg-gray-900 px-2 py-1 text-[11px] text-white">
                      <div className="font-medium">{label}</div>
                      {series.map((s) => (
                        <div key={s.name}>{series.length > 1 ? `${s.name}: ` : ""}{formatNumber(s.values[i] ?? 0, 2)}</div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
          <div className="mt-1 flex text-[11px] text-gray-500" aria-hidden>
            {labels.map((l, i) => (
              <span key={`${l}-${i}`} className="flex-1 truncate px-0.5 text-center" title={l}>{n > 16 && i % Math.ceil(n / 12) ? "" : l}</span>
            ))}
          </div>
        </div>
      </div>
    </figure>
  );
}

function Donut({ title, labels, values }: { title: string; labels: string[]; values: number[] }) {
  const total = values.reduce((a, v) => a + Math.max(0, v), 0);
  let at = 0;
  const R = 40;
  const C = 2 * Math.PI * R;
  return (
    <figure className="flex flex-wrap items-center gap-6 border-b border-gray-200 px-4 py-4" aria-label={title}>
      <svg viewBox="0 0 100 100" className="h-40 w-40 -rotate-90" aria-hidden>
        <circle cx="50" cy="50" r={R} fill="none" stroke="#eef0f2" strokeWidth="16" />
        {values.map((v, i) => {
          const part = total ? (Math.max(0, v) / total) * C : 0;
          const el = <circle key={labels[i]} cx="50" cy="50" r={R} fill="none" stroke={COLOURS[i % COLOURS.length]} strokeWidth="16" strokeDasharray={`${part} ${C - part}`} strokeDashoffset={-at} />;
          at += part;
          return el;
        })}
      </svg>
      <figcaption className="text-[13px] text-gray-700">
        <div className="mb-2 font-medium">{title}</div>
        {labels.map((l, i) => (
          <div key={l} className="flex items-center gap-2">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: COLOURS[i % COLOURS.length] }} />
            <span>{l}</span>
            <span className="tabular-nums text-gray-600">{formatNumber(values[i], 2)}</span>
          </div>
        ))}
      </figcaption>
    </figure>
  );
}
