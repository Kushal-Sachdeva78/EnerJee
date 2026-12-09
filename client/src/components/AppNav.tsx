import { Link, useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Zap, Home, BarChart3, Building2, Brain, Mail, LogOut } from "lucide-react";
import { cn } from "@/lib/utils";
import { AnimatedBackground } from "@/components/motion-primitives/animated-background";

interface AppNavProps {
  isAuthenticated: boolean;
}

const NAV_ITEMS = [
  { path: "/home", label: "Home", icon: Home, requiresAuth: true },
  { path: "/forecasting", label: "Planner", icon: BarChart3, requiresAuth: true },
  { path: "/smart-city", label: "Smart City", icon: Building2, requiresAuth: true },
  { path: "/ai-mentor", label: "EnerJeePT", icon: Brain, requiresAuth: true },
  { path: "/contact", label: "Contact", icon: Mail, requiresAuth: false },
];

export default function AppNav({ isAuthenticated }: AppNavProps) {
  const [location] = useLocation();

  const handleLogout = async () => {
    try {
      const response = await fetch("/api/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
      });
      
      if (response.ok) {
        window.location.href = "/";
      } else {
        console.error("Logout failed with status:", response.status);
        window.location.href = "/";
      }
    } catch (error) {
      console.error("Logout error:", error);
      window.location.href = "/";
    }
  };

  return (
    <nav className="border-b bg-background/95 backdrop-blur-sm supports-backdrop-filter:bg-background/60 sticky top-0 z-50">
      <div className="container mx-auto px-4">
        <div className="flex h-16 items-center justify-between">
          {/* Logo */}
          <Link href={isAuthenticated ? "/home" : "/"}>
            <div className="flex items-center gap-2 hover-elevate active-elevate-2 cursor-pointer px-3 py-2 rounded-md" data-testid="link-logo">
              <Zap className="w-6 h-6 text-primary" />
              <span className="text-xl text-primary italic font-bold" style={{ fontFamily: "'Times New Roman MT Condensed', 'Times New Roman', serif" }}>
                EnerJee
              </span>
            </div>
          </Link>

          {/* Navigation Links: a pill glides under whichever link the pointer is on */}
          <div className="flex items-center gap-1">
            <AnimatedBackground
              className="rounded-md bg-accent"
              transition={{ type: "spring", bounce: 0.15, duration: 0.3 }}
              enableHover
            >
              {NAV_ITEMS.filter((item) => !item.requiresAuth || isAuthenticated).map((item) => {
                const isActive = location === item.path;
                const Icon = item.icon;
                return (
                  <Link
                    key={item.path}
                    href={item.path}
                    data-id={item.path}
                    aria-current={isActive ? "page" : undefined}
                    className={cn(
                      "h-9 items-center gap-2 rounded-md px-3 text-sm font-medium transition-colors",
                      isActive ? "text-primary" : "text-foreground/75 hover:text-foreground",
                    )}
                    data-testid={`nav-${item.label.toLowerCase().replace(' ', '-')}`}
                  >
                    <span className="flex items-center gap-2">
                      <Icon className="w-4 h-4" />
                      <span className="hidden md:inline">{item.label}</span>
                      {isActive && <span className="sr-only">(current page)</span>}
                    </span>
                  </Link>
                );
              })}
            </AnimatedBackground>

            {isAuthenticated && (
              <Button
                variant="ghost"
                onClick={handleLogout}
                className="gap-2"
                data-testid="button-logout"
              >
                <LogOut className="w-4 h-4" />
                <span className="hidden md:inline">Logout</span>
              </Button>
            )}
          </div>
        </div>
      </div>
    </nav>
  );
}
