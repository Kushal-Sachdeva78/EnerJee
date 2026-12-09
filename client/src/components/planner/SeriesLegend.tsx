export interface LegendEntry { label: string; color: string; dashed?: boolean; line?: boolean }

export default function SeriesLegend({ items }: { items: LegendEntry[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground" aria-label="Legend">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          {item.line ? (
            <svg width="18" height="8" aria-hidden>
              <line x1="0" y1="4" x2="18" y2="4" stroke={item.color} strokeWidth="2" strokeDasharray={item.dashed ? "4 3" : undefined} />
            </svg>
          ) : (
            <span className="inline-block w-3 h-3 rounded-[3px]" style={{ background: item.color }} aria-hidden />
          )}
          <span className="text-foreground/80">{item.label}</span>
        </li>
      ))}
    </ul>
  );
}
