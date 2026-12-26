import { ChevronUp } from "lucide-react";
import { Badge } from "./ui";
import type { AnalyzedRoute, Checkpoint } from "../types";
import { RISK_COLORS } from "../types";

interface CheckpointTableProps {
  route: AnalyzedRoute;
  expanded: boolean;
  onToggleExpand: () => void;
  onSelectCheckpoint: (cp: Checkpoint) => void;
}

function formatEtaShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function CheckpointTable({
  route,
  expanded,
  onToggleExpand,
  onSelectCheckpoint,
}: CheckpointTableProps) {
  return (
    <div className="pointer-events-auto overflow-hidden rounded-2xl border border-[var(--m3-outline)] bg-[var(--m3-surface-elevated)] shadow-2xl backdrop-blur-md">
      <button
        type="button"
        onClick={onToggleExpand}
        className="flex w-full items-center justify-between px-4 py-2.5 text-left transition-colors hover:bg-[var(--m3-surface-high)]/60"
      >
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: route.color }} />
          <span className="text-xs font-semibold text-[var(--m3-on-surface)]">
            {route.name} Checkpoints
          </span>
          <span className="font-mono text-[11px] text-[var(--m3-on-surface-variant)]">
            {route.checkpoints.length} stops
          </span>
        </div>
        <div className="flex items-center gap-1 text-[11px] font-medium text-[var(--m3-on-surface-variant)]">
          <span>{expanded ? "Hide table" : "Show breakdown"}</span>
          <ChevronUp
            className={`h-3.5 w-3.5 transition-transform duration-200 ${
              expanded ? "rotate-180" : "rotate-0"
            }`}
          />
        </div>
      </button>

      {expanded && (
        <div
          role="region"
          aria-label={`${route.name} checkpoint weather breakdown`}
          tabIndex={0}
          className="max-h-52 overflow-auto border-t border-[var(--m3-outline)]"
        >
          <table className="w-full min-w-[600px] border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-[var(--m3-surface-low)] text-[11px] font-medium text-[var(--m3-on-surface-variant)]">
              <tr>
                <th className="px-4 py-2">Mile</th>
                <th className="px-3 py-2">ETA</th>
                <th className="px-3 py-2">Wind</th>
                <th className="px-3 py-2">Rain</th>
                <th className="px-3 py-2">Snow</th>
                <th className="px-3 py-2">Risk</th>
                <th className="px-4 py-2">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--m3-outline)]/70">
              {route.checkpoints.map((cp) => (
                <tr
                  key={cp.index}
                  onClick={() => onSelectCheckpoint(cp)}
                  className="cursor-pointer transition-colors hover:bg-[var(--m3-surface-high)]/65"
                >
                  <td className="whitespace-nowrap px-4 py-2 font-mono font-medium text-[var(--m3-on-surface)]">
                    {cp.mile.toFixed(0)} mi
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-[var(--m3-on-surface-variant)]">
                    {formatEtaShort(cp.eta_utc)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono">
                    {cp.weather.wind_mph.toFixed(1)} mph
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono">
                    {cp.weather.rain_in_hr.toFixed(2)} in/hr
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono">
                    {cp.weather.snow_in_hr.toFixed(2)} in/hr
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    <Badge tone="custom" color={RISK_COLORS[cp.risk.key]}>
                      {cp.risk.label}
                    </Badge>
                  </td>
                  <td className="max-w-[240px] truncate px-4 py-2 text-[var(--m3-on-surface-variant)]">
                    {cp.risk.reason}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
