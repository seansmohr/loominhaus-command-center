"use client";

import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  ReferenceLine,
} from "recharts";

export function TrendChart({
  data,
  lines,
  markers = [],
}: {
  data: Record<string, string | number | null>[];
  lines: { key: string; name: string; color: string }[];
  markers?: { date: string; title: string }[];
}) {
  if (data.length === 0) {
    return <p className="text-sm text-muted-foreground">No daily snapshots yet.</p>;
  }
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 16, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="rgba(148,163,184,0.15)" vertical={false} />
          <XAxis dataKey="date" tick={{ fill: "#9fb3cc", fontSize: 11 }} minTickGap={24} />
          <YAxis tick={{ fill: "#9fb3cc", fontSize: 11 }} width={48} />
          <Tooltip contentStyle={{ background: "#102038", border: "1px solid #2a4468", borderRadius: 8 }} />
          {lines.map((line) => (
            <Line key={line.key} type="monotone" dataKey={line.key} name={line.name} stroke={line.color} dot={false} strokeWidth={2} />
          ))}
          {markers.map((marker) => (
            <ReferenceLine key={marker.date + marker.title} x={marker.date} stroke="#7dd3fc" strokeDasharray="3 3" label={{ value: marker.title, fill: "#bae6fd", fontSize: 10, position: "insideTopLeft" }} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
