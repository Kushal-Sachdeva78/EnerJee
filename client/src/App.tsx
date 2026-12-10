import { lazy, Suspense } from "react";
import { Router, Switch, Route } from "wouter";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "./lib/queryClient";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import AppNav from "@/components/AppNav";
import SiteFooter from "@/components/SiteFooter";
import HomePage from "@/pages/home";

// Pages load on demand so the first screen ships only what it shows.
const PlannerPage = lazy(() => import("@/pages/planner"));
const MethodsPage = lazy(() => import("@/pages/methods"));
const SmartCityPage = lazy(() => import("@/pages/smart-city"));
const MentorPage = lazy(() => import("@/pages/ai-mentor"));
const NotFound = lazy(() => import("@/pages/not-found"));

// On GitHub Pages the app lives under /EnerJee/; locally it is at the root.
const base = import.meta.env.BASE_URL.replace(/\/$/, "");

function PageFallback() {
  return <div className="min-h-[60vh]" aria-busy="true" />;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Router base={base}>
          <AppNav />
          <Suspense fallback={<PageFallback />}>
            <Switch>
              <Route path="/" component={HomePage} />
              <Route path="/planner" component={PlannerPage} />
              <Route path="/methods" component={MethodsPage} />
              <Route path="/smart-city" component={SmartCityPage} />
              <Route path="/enerjeept" component={MentorPage} />
              <Route component={NotFound} />
            </Switch>
          </Suspense>
          <SiteFooter />
        </Router>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
