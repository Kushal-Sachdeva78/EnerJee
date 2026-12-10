export interface LegendEntry { label: string; color: string; line?: boolean; dashed?: boolean }

export default function Legend({ items }: { items: LegendEntry[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-text-secondary" aria-label="Legend">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          {item.line ? (
            <svg width="16" height="8" aria-hidden>
              <line x1="0" y1="4" x2="16" y2="4" stroke={item.color} strokeWidth="2" strokeDasharray={item.dashed ? "3 3" : undefined} />
            </svg>
          ) : (
            <span className="inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: item.color }} aria-hidden />
          )}
          {item.label}
        </li>
      ))}
    </ul>
  );
}
