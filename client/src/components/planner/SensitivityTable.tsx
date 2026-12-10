import type { SensitivityResult } from "@/lib/solver";
import { fmt } from "@/lib/energy";

export default function SensitivityTable({ data }: { data: SensitivityResult | null }) {
  const max = Math.max(1, ...(data?.points ?? []).map((p) => p.batteryMWh));
  return (
    <section className="min-w-0">
      <h2 className="text-[17px]">If batteries cost more or less</h2>
      <p className="text-[13px] text-muted-foreground">
        The same plan re-solved at half to one and a half times the assumed battery price
      </p>
      {!data ? (
        <div className="mt-4 space-y-2" aria-busy="true">
          {[0, 1, 2, 3, 4].map((i) => <div key={i} className="h-7 rounded-sm bg-raised" />)}
        </div>
      ) : (
        <table className="mt-4 w-full text-[15px]">
          <thead>
            <tr className="text-[13px] text-text-secondary">
              <th scope="col" className="pb-2 text-left font-normal">Battery price</th>
              <th scope="col" className="pb-2 text-left font-normal">Battery built</th>
              <th scope="col" className="pb-2 text-right font-normal">Cost per MWh</th>
              <th scope="col" className="pb-2 text-right font-normal">CO₂ a year</th>
            </tr>
          </thead>
          <tbody>
            {data.points.map((p) => (
              <tr key={p.batteryCostFactor} className={`border-t border-hairline ${p.batteryCostFactor === 1 ? "font-medium" : ""}`}>
                <th scope="row" className="tabular py-2 text-left font-[inherit]">
                  {fmt.rs(p.batteryCostRsPerKWh)}/kWh
                  {p.batteryCostFactor === 1 && <span className="ml-1 text-[12px] font-normal text-muted-foreground">assumed</span>}
                </th>
                <td className="py-2">
                  <div className="flex items-center gap-2">
                    <div className="h-2 rounded-[2px] bg-primary" style={{ width: `${Math.max(2, (p.batteryMWh / max) * 120)}px` }} aria-hidden />
                    <span className="tabular text-[13px]">{fmt.mwh(p.batteryMWh)}</span>
                  </div>
                </td>
                <td className="tabular py-2 text-right">{fmt.rs(p.costPerMWh)}</td>
                <td className="tabular py-2 text-right">{fmt.kt(p.emissionsTonnesPerYear)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
