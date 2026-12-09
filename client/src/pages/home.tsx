import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Link } from "wouter";
import { ArrowRight, BarChart3, Brain, Building2, CloudSun } from "lucide-react";
import EnergyFlowHero from "@/components/EnergyFlowHero";

const FEATURES = [
  {
    icon: <CloudSun className="w-7 h-7" />,
    title: "Real weather, every hour",
    description: "A full year of hourly sun, wind and temperature from NASA POWER for six Indian regions, turned into solar, wind and demand profiles.",
  },
  {
    icon: <BarChart3 className="w-7 h-7" />,
    title: "One optimisation, the whole mix",
    description: "A linear program decides how much solar, wind and storage to build and how to run them every hour, trading cost against emissions.",
  },
  {
    icon: <Building2 className="w-7 h-7" />,
    title: "Smart City simulator",
    description: "Spend an investment budget across solar, wind, hydro and tidal and see how a city's output, emissions and satisfaction respond.",
  },
  {
    icon: <Brain className="w-7 h-7" />,
    title: "EnerJeePT",
    description: "Ask about your results in plain language; without an AI key it answers in offline mode from the numbers of your plan.",
  },
];

export default function HomePage() {
  return (
    <div className="min-h-screen bg-background">
      <section className="container mx-auto px-4 pt-14 pb-10 md:pt-20">
        <div className="text-center max-w-4xl mx-auto">
          <h1 className="italic text-emerald-400 font-normal drop-shadow-[0_0_30px_hsl(158_64%_48%/0.35)] text-[96px] md:text-[125px] leading-none mb-6"
            style={{ fontFamily: "'Times New Roman MT Condensed', 'Times New Roman', serif", letterSpacing: "-0.08em" }}>
            EnerJee
          </h1>
          <h2 className="text-4xl md:text-5xl font-bold mb-4"><span className="text-gradient">Plan a region's renewable energy mix</span></h2>
          <p className="text-lg md:text-xl text-muted-foreground mb-8 max-w-2xl mx-auto">
            How much solar, wind and storage should a region build, and how should it run them hour by hour?
            EnerJee answers with real weather and a linear program, then shows the trade-off between cost and carbon.
          </p>
          <Link href="/forecasting">
            <Button size="lg" className="gap-2" data-testid="button-get-started">
              Open the planner <ArrowRight className="w-4 h-4" />
            </Button>
          </Link>
        </div>
        <div className="mt-10">
          <EnergyFlowHero />
        </div>
        <dl className="mt-6 grid grid-cols-3 max-w-2xl mx-auto text-center">
          {[
            { k: "6", v: "regions" },
            { k: "8,760", v: "hours of weather each" },
            { k: "< 1 s", v: "to solve a 5,380-variable plan" },
          ].map((s) => (
            <div key={s.v}>
              <dt className="text-2xl font-semibold tabular-nums">{s.k}</dt>
              <dd className="text-xs text-muted-foreground">{s.v}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="container mx-auto px-4 pb-16">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {FEATURES.map((feature) => (
            <Card key={feature.title} className="hover-elevate">
              <CardContent className="p-6">
                <div className="w-14 h-14 bg-primary/10 rounded-lg flex items-center justify-center mb-4 text-primary">{feature.icon}</div>
                <h3 className="font-semibold mb-2 text-lg">{feature.title}</h3>
                <p className="text-sm text-muted-foreground">{feature.description}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section className="container mx-auto px-4 pb-16">
        <Card className="bg-primary/5 border-primary/20">
          <CardContent className="p-8 text-center">
            <h3 className="text-2xl font-bold mb-4">Started at the ShriTeq Hackathon, November 2025</h3>
            <p className="text-muted-foreground mb-6 max-w-2xl mx-auto">
              The hackathon version won first place. This version replaces its simulated data and greedy optimiser with real
              weather and a linear program; the original is tagged v1-hackathon in the repository.
            </p>
            <div className="flex gap-4 justify-center flex-wrap">
              <Link href="/forecasting"><Button size="lg" data-testid="link-forecasting">Regional planner</Button></Link>
              <Link href="/smart-city"><Button size="lg" variant="outline" data-testid="link-smart-city">Smart City simulator</Button></Link>
            </div>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
