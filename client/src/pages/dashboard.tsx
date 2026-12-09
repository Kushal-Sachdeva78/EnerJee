import { useEffect, useState } from "react";
import ConfigSidebar, { type OptimizationConfig } from "@/components/ConfigSidebar";
import Dashboard from "@/components/Dashboard";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { isUnauthorizedError } from "@/lib/authUtils";
import type { FrontierResponse, PlanResponse } from "@shared/api-types";

export default function DashboardPage() {
  const { toast } = useToast();
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const [isLoading, setIsLoading] = useState(false);
  const [plan, setPlan] = useState<PlanResponse | undefined>();
  const [frontier, setFrontier] = useState<FrontierResponse | undefined>();
  const [frontierLoading, setFrontierLoading] = useState(false);

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      toast({ title: "Unauthorized", description: "Please log in to continue", variant: "destructive" });
      setTimeout(() => { window.location.href = "/"; }, 500);
    }
  }, [isAuthenticated, authLoading, toast]);

  const handleUnauthorized = (error: unknown) => {
    if (!isUnauthorizedError(error as Error)) return false;
    toast({ title: "Unauthorized", description: "Please log in to continue", variant: "destructive" });
    setTimeout(() => { window.location.href = "/"; }, 500);
    return true;
  };

  const handleRunOptimization = async (config: OptimizationConfig) => {
    setIsLoading(true);
    try {
      const res = await apiRequest("POST", "/api/optimize", config);
      const response = (await res.json()) as PlanResponse;
      setPlan(response);
      toast({
        title: "Plan ready",
        description: `${response.region.name}: solved ${response.solver.variables.toLocaleString("en-IN")} variables in ${response.solver.solveMs.toFixed(0)} ms.`,
      });

      // The trade-off curve needs eight more solves, so it loads after the main result.
      setFrontierLoading(true);
      setFrontier(undefined);
      apiRequest("POST", "/api/frontier", { region: config.region, energyFocus: config.energyFocus })
        .then((r) => r.json())
        .then((f: FrontierResponse) => setFrontier(f))
        .catch((e) => { if (!handleUnauthorized(e)) console.error("Frontier failed", e); })
        .finally(() => setFrontierLoading(false));
    } catch (error) {
      if (handleUnauthorized(error)) return;
      console.error("Error running optimization:", error);
      toast({ title: "Optimisation failed", description: "The solver could not finish. Please try again.", variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  };

  if (authLoading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="w-16 h-16 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="container mx-auto px-4 py-8 max-w-[1500px]">
      <div className="mb-10">
        <div className="flex flex-wrap items-center gap-2 mb-4">
          {["Linear program · HiGHS", "NASA POWER 2023 · hourly", "6 regions", "Cost ↔ CO₂ trade-off"].map((t) => (
            <span key={t} className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 text-xs text-muted-foreground">{t}</span>
          ))}
        </div>
        <h1 className="text-5xl md:text-6xl font-bold tracking-tight mb-3">
          <span className="text-gradient">Regional Energy Planner</span>
        </h1>
        <p className="text-muted-foreground text-lg max-w-3xl">
          Plan the solar, wind and storage a region should add, and how to run them hour by hour, from a year of NASA weather.
          One linear program balances cost against emissions; a rule-of-thumb plan shows what the optimisation adds.
        </p>
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-[340px_1fr] gap-6">
        <div>
          <ConfigSidebar onRunOptimization={handleRunOptimization} isLoading={isLoading} />
        </div>
        <div className="min-w-0">
          <Dashboard plan={plan} frontier={frontier} frontierLoading={frontierLoading} />
        </div>
      </div>
    </div>
  );
}
