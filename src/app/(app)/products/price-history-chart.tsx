"use client";

import { useMemo, useState } from "react";
import { formatDate, formatMoney } from "@/lib/format";
import type { ProductPriceHistoryRow } from "@/lib/supabase/types";

const WIDTH = 560;
const HEIGHT = 200;
const PAD = { top: 16, right: 16, bottom: 24, left: 48 };

export function PriceHistoryChart({ history }: { history: ProductPriceHistoryRow[] }) {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const points = useMemo(
    () =>
      [...history]
        .sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at))
        .map((h) => ({ price: h.purchase_price, date: h.created_at })),
    [history]
  );

  if (points.length === 0) {
    return <p className="text-sm text-muted-foreground">Няма записана история на цената.</p>;
  }

  if (points.length === 1) {
    return (
      <p className="text-sm">
        Единствена записана цена: <span className="font-medium">{formatMoney(points[0].price)}</span> на{" "}
        {formatDate(points[0].date)}
      </p>
    );
  }

  const prices = points.map((p) => p.price);
  const minPrice = Math.min(...prices);
  const maxPrice = Math.max(...prices);
  const span = maxPrice - minPrice || 1;
  const yPad = span * 0.15;
  const yMin = Math.max(0, minPrice - yPad);
  const yMax = maxPrice + yPad;

  const plotW = WIDTH - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;

  const x = (i: number) => PAD.left + (points.length === 1 ? 0 : (i / (points.length - 1)) * plotW);
  const y = (price: number) => PAD.top + plotH - ((price - yMin) / (yMax - yMin)) * plotH;

  const linePath = points.map((p, i) => `${i === 0 ? "M" : "L"} ${x(i)} ${y(p.price)}`).join(" ");

  const yTicks = [yMin, (yMin + yMax) / 2, yMax];
  const hover = hoverIndex != null ? points[hoverIndex] : null;

  return (
    <div className="viz-root" style={{ ["--series-1" as string]: "#2a78d6" }}>
      <style>{`
        .viz-root { color-scheme: light; }
        @media (prefers-color-scheme: dark) {
          :root:where(:not([data-theme="light"])) .viz-root { color-scheme: dark; }
          :root:where(:not([data-theme="light"])) .viz-root .chart-line { stroke: #3987e5; }
          :root:where(:not([data-theme="light"])) .viz-root .chart-dot { fill: #3987e5; }
        }
        :root[data-theme="dark"] .viz-root .chart-line { stroke: #3987e5; }
        :root[data-theme="dark"] .viz-root .chart-dot { fill: #3987e5; }
      `}</style>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="w-full"
        onMouseLeave={() => setHoverIndex(null)}
      >
        {yTicks.map((t, i) => (
          <g key={i}>
            <line
              x1={PAD.left}
              x2={WIDTH - PAD.right}
              y1={y(t)}
              y2={y(t)}
              stroke="currentColor"
              className="text-border"
              strokeWidth={1}
            />
            <text x={PAD.left - 8} y={y(t)} textAnchor="end" dominantBaseline="middle" className="fill-muted-foreground text-[9px]">
              {formatMoney(t)}
            </text>
          </g>
        ))}

        <path d={linePath} fill="none" className="chart-line" stroke="#2a78d6" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />

        {points.map((p, i) => (
          <circle
            key={i}
            cx={x(i)}
            cy={y(p.price)}
            r={i === points.length - 1 || i === hoverIndex ? 4 : 3}
            className="chart-dot"
            fill="#2a78d6"
            stroke="var(--background)"
            strokeWidth={2}
          />
        ))}

        {/* Hover hit targets */}
        {points.map((p, i) => (
          <rect
            key={`hit-${i}`}
            x={x(i) - plotW / points.length / 2}
            y={PAD.top}
            width={plotW / points.length}
            height={plotH}
            fill="transparent"
            onMouseEnter={() => setHoverIndex(i)}
          />
        ))}

        {hoverIndex != null && (
          <line
            x1={x(hoverIndex)}
            x2={x(hoverIndex)}
            y1={PAD.top}
            y2={PAD.top + plotH}
            stroke="currentColor"
            className="text-muted-foreground"
            strokeWidth={1}
            strokeDasharray="3 3"
          />
        )}

        <text x={PAD.left} y={HEIGHT - 6} className="fill-muted-foreground text-[9px]">
          {formatDate(points[0].date)}
        </text>
        <text x={WIDTH - PAD.right} y={HEIGHT - 6} textAnchor="end" className="fill-muted-foreground text-[9px]">
          {formatDate(points[points.length - 1].date)}
        </text>
      </svg>

      {hover && (
        <div className="mt-1 text-center text-xs text-muted-foreground">
          {formatDate(hover.date)} · <span className="font-medium text-foreground">{formatMoney(hover.price)}</span>
        </div>
      )}
    </div>
  );
}
