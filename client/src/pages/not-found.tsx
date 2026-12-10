import { Link } from "wouter";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-[760px] px-4 pb-24 pt-32 sm:px-6">
      <h1 className="text-[32px]">This page doesn't exist</h1>
      <p className="mt-3 text-[15px] text-text-secondary">The link may be old. The planner is where the work happens.</p>
      <Link href="/planner" className="mt-6 inline-flex h-10 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover">
        Open the planner
      </Link>
    </main>
  );
}
