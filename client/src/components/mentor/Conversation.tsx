// The conversation in the middle of the page: questions, answers drawn from the plan on screen, a
// small figure from its hourly rows where one helps, and a line saying the figures were checked.
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { motion, MotionConfig } from "motion/react";
import type { PlanResult } from "@shared/model/planner";
import {
  mentorAnswer, suggestedQuestions,
  type AnswerFigure as FigureKind, type MentorAction, type MentorContext, type PanelKey, type Segment,
} from "@shared/mentor";
import AITextLoading from "@/components/kokonutui/ai-text-loading";
import { Chip, type Tone } from "@/components/ui/capsule";
import { DrawCheck } from "@/components/ui/draw-check";
import { CURVE, prefersReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { ask as askMentor, type Reply } from "./ask";
import { BatteryDay, CostSplit, CurtailmentWeeks, GridDuration, MixDay } from "./charts";
import { useHighlight } from "./highlight";
import { PlanBar } from "./PlanBar";
import type { MentorPlan } from "./use-mentor-plan";

export interface Message {
  id: number;
  role: "user" | "assistant";
  text: string;
  reply?: Reply;
  /** The plan and figures the answer was worked out from (the plan may change afterwards). */
  plan?: PlanResult | null;
  ctx?: MentorContext;
  label?: string;
}

export interface Conversation {
  messages: Message[];
  pending: string | null;
  ask: (question: string) => void;
}

const planLabel = (ctx?: MentorContext) =>
  ctx?.region ? `${ctx.region}${typeof ctx.costWeight === "number" ? ` at cost weight ${ctx.costWeight.toFixed(2)}` : ""}` : "this plan";

/** One question at a time; a question asked while the plan re-solves waits for the new plan. */
export function useConversation(mentor: MentorPlan): Conversation {
  const [messages, setMessages] = useState<Message[]>([]);
  const [pending, setPending] = useState<string | null>(null);
  const busy = useRef(false);
  const seq = useRef(0);

  const ask = useCallback((q: string) => {
    const question = q.trim().slice(0, 500);
    if (!question || busy.current) return;
    busy.current = true;
    setMessages((m) => [...m, { id: ++seq.current, role: "user", text: question }]);
    setPending(question);
  }, []);

  const { ctx, solving } = mentor;
  const plan = mentor.solved?.plan ?? null;
  useEffect(() => {
    if (pending === null || solving) return;
    let alive = true;
    const started = performance.now();
    askMentor(pending, ctx).then(async (reply) => {
      // Long enough to read that it is working; a language model takes as long as it takes.
      const wait = (prefersReducedMotion() ? 250 : 800) - (performance.now() - started);
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      if (!alive) return;
      setMessages((m) => [...m, { id: ++seq.current, role: "assistant", text: "", reply, plan, ctx, label: planLabel(ctx) }]);
      busy.current = false;
      setPending(null);
    });
    return () => { alive = false; };
  }, [pending, solving, ctx, plan]);

  return { messages, pending, ask };
}

// ---- Rendering answers ---------------------------------------------------------------------------------

/** Figures of a source carry its key dot, as in the charts' legends; the rest stay plain. */
const TONE: Partial<Record<PanelKey, Tone>> = { solar: "solar", wind: "wind", battery: "battery", soc: "battery", grid: "grid" };

const PILL = "inline-flex h-9 items-center rounded-full px-4 text-[13.5px] transition-colors duration-150";
const PILL_SECONDARY = cn(PILL, "border border-hairline-strong bg-[rgb(255_255_255/0.05)] text-foreground hover:bg-[rgb(255_255_255/0.11)]");
const PILL_PRIMARY = cn(PILL, "bg-primary font-medium text-primary-foreground hover:bg-primary-hover");

function FigureChip({ seg, live }: { seg: Extract<Segment, { kind: "fig" }>; live: boolean }) {
  const { active, setActive } = useHighlight();
  const panel = seg.panel;
  // A figure with no twin in the side panels (a model constant, the year) stays plain text.
  if (panel === undefined) return <span className="tabular text-foreground">{seg.text}</span>;
  const tied = live;
  const lit = tied && active === panel;
  return (
    <span onMouseEnter={tied ? () => setActive(panel) : undefined} onMouseLeave={tied ? () => setActive(null) : undefined}>
      <Chip tone={TONE[panel]}
        className={cn("mx-[1px] text-[0.93em] tabular transition-colors duration-150", tied && "cursor-default hover:bg-[rgb(255_255_255/0.1)]",
          lit && "border-[rgb(255_178_36/0.7)] bg-[rgb(255_178_36/0.12)]")}>
        {seg.text}
      </Chip>
    </span>
  );
}

type Piece =
  | { type: "text"; text: string }
  | { type: "figure"; before: string; seg: Extract<Segment, { kind: "fig" }>; after: string }
  | { type: "other"; seg: Exclude<Segment, { kind: "text" | "fig" }> };

/** Keeps an opening bracket and the punctuation after a figure on the figure's line. */
function pieces(segs: Segment[]): Piece[] {
  const out: Piece[] = [];
  const texts = segs.map((s) => (s.kind === "text" ? s.text : ""));
  segs.forEach((s, i) => {
    if (s.kind === "text") { if (texts[i]) out.push({ type: "text", text: texts[i] }); return; }
    if (s.kind !== "fig") { out.push({ type: "other", seg: s }); return; }
    let before = "", after = "";
    const prev = out[out.length - 1];
    if (prev?.type === "text" && prev.text.endsWith("(")) { before = "("; prev.text = prev.text.slice(0, -1); }
    const next = segs[i + 1];
    const tail = next?.kind === "text" ? /^[).,;:!?]+/.exec(texts[i + 1])?.[0] : undefined;
    if (tail) { after = tail; texts[i + 1] = texts[i + 1].slice(tail.length); }
    out.push({ type: "figure", before, seg: s, after });
  });
  return out;
}

function Segments({ segs, live, onAction }: { segs: Segment[]; live: boolean; onAction: (a: MentorAction) => void }) {
  return (
    <>
      {pieces(segs).map((p, i) => {
        if (p.type === "text") return <Fragment key={i}>{p.text}</Fragment>;
        if (p.type === "figure") {
          return (p.before || p.after)
            ? <span key={i} className="whitespace-nowrap">{p.before}<FigureChip seg={p.seg} live={live} />{p.after}</span>
            : <FigureChip key={i} seg={p.seg} live={live} />;
        }
        const s = p.seg;
        if (s.kind === "link") return <Link key={i} href={s.href} className={PILL_SECONDARY}>{s.text}</Link>;
        return <button key={i} type="button" onClick={() => onAction(s.action)} className={PILL_PRIMARY}>{s.text}</button>;
      })}
    </>
  );
}

function Paragraphs({ paragraphs, live, onAction, className }: { paragraphs: Segment[][]; live: boolean; onAction: (a: MentorAction) => void; className?: string }) {
  return (
    <>
      {paragraphs.map((p, i) => p.every((s) => s.kind === "link" || s.kind === "action")
        ? <div key={i} className="flex flex-wrap gap-2 pt-1"><Segments segs={p} live={live} onAction={onAction} /></div>
        : <p key={i} className={cn("text-[15px] leading-[1.8] text-[rgb(241_242_243/0.92)]", className)}><Segments segs={p} live={live} onAction={onAction} /></p>)}
    </>
  );
}

function AnswerFigure({ kind, plan, ctx, revealKey }: { kind: FigureKind; plan: PlanResult; ctx?: MentorContext; revealKey: string }) {
  const rows = plan.dispatch.optimized;
  switch (kind) {
    case "cost-split": return ctx?.costBreakdown && ctx.baselineCostBreakdown ? <CostSplit ctx={ctx} revealKey={revealKey} /> : null;
    case "mix-day": return <MixDay rows={rows} revealKey={revealKey} />;
    case "battery-day": return <BatteryDay rows={rows} revealKey={revealKey} />;
    case "grid-duration": return <GridDuration rows={rows} limit={plan.region.gridImportLimitMW} revealKey={revealKey} />;
    case "curtailment-weeks": return ctx?.weekly?.length ? <CurtailmentWeeks weekly={ctx.weekly} revealKey={revealKey} /> : null;
    default: return null;
  }
}

function checkLine(reply: Reply, label: string) {
  const { total, matched, unmatched } = reply.check;
  if (total === 0) return `Checked against this plan, ${label}: this answer quotes no figures.`;
  if (unmatched.length === 0) return total === 1
    ? `Checked against this plan: the figure matches ${label}.`
    : `Checked against this plan: all ${total} figures match ${label}.`;
  return `${matched} of ${total} figures match ${label}; not found in the plan: ${unmatched.join(", ")}.`;
}

function AnswerView({ msg, live, onAction }: { msg: Message; live: boolean; onAction: (a: MentorAction) => void }) {
  const reply = msg.reply!;
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    let b = 0;
    const a = requestAnimationFrame(() => { b = requestAnimationFrame(() => setDrawn(true)); });
    return () => { cancelAnimationFrame(a); cancelAnimationFrame(b); };
  }, []);
  const ok = reply.check.unmatched.length === 0;
  return (
    <motion.article initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.26, ease: CURVE.out }}
      className="space-y-3" aria-label="EnerJeePT's answer" data-role="assistant">
      <Paragraphs paragraphs={reply.answer.paragraphs} live={live} onAction={onAction} />
      <footer className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-[12.5px] leading-5 text-muted-foreground">
        <span className="flex items-center gap-2">
          <DrawCheck progress={drawn ? 1 : 0} ok={ok} size={18} />
          <span>{checkLine(reply, msg.label ?? "this plan")}</span>
        </span>
        <span>{reply.mode === "demo" ? "Demo mode: worked out in your browser, without a language model" : "Written by a language model from this plan's figures"}</span>
      </footer>
      {reply.answer.figure && msg.plan && (
        <div className="pt-1">
          <AnswerFigure kind={reply.answer.figure} plan={msg.plan} ctx={msg.ctx} revealKey={`m${msg.id}`} />
        </div>
      )}
    </motion.article>
  );
}

function Suggestions({ questions, onAsk, disabled }: { questions: string[]; onAsk: (q: string) => void; disabled?: boolean }) {
  return (
    <div className="flex flex-wrap gap-2">
      {questions.map((q) => (
        <button key={q} type="button" disabled={disabled} onClick={() => onAsk(q)}
          className="h-9 rounded-full border border-hairline-strong bg-[rgb(255_255_255/0.04)] px-4 text-[13.5px] text-text-secondary transition-colors duration-150 hover:bg-[rgb(255_255_255/0.1)] hover:text-foreground disabled:opacity-50">
          {q}
        </button>
      ))}
    </div>
  );
}

function ModePill({ hasModel }: { hasModel: boolean }) {
  return (
    <span className="inline-flex h-7 shrink-0 items-center gap-2 rounded-full border border-hairline-strong bg-[rgb(255_255_255/0.04)] px-3 text-[12px] text-text-secondary"
      title={hasModel ? "Answers come from a language model given this plan's figures; demo mode answers if it is unavailable." : "No language model is connected here: answers are worked out in your browser from this plan's numbers."}>
      {hasModel ? "Language model" : "Demo mode"}
    </span>
  );
}

export function ChatPanel({ mentor, convo, hasModel, onAction, className }: {
  mentor: MentorPlan; convo: Conversation; hasModel: boolean; onAction: (a: MentorAction) => void; className?: string;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [input, setInput] = useState("");
  const { messages, pending, ask } = convo;
  const plan = mentor.solved?.plan ?? null;
  const lastAnswer = [...messages].reverse().find((m) => m.role === "assistant");

  // Keep the newest question in view, with its answer below it: inside the panel on wide screens,
  // in the page on phones, where the conversation flows with the page.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const users = el.querySelectorAll<HTMLElement>("[data-role=user]");
    const last = users[users.length - 1];
    const behavior = prefersReducedMotion() ? "auto" : "smooth";
    if (window.matchMedia("(min-width: 1024px)").matches) {
      const top = last ? Math.min(last.offsetTop - 16, el.scrollHeight - el.clientHeight) : 0;
      el.scrollTo({ top, behavior });
    } else if (last) {
      last.scrollIntoView({ behavior, block: "start" });
    }
  }, [messages.length, pending]);

  const summary = mentor.ctx && typeof mentor.ctx.optimizedCost === "number" ? mentorAnswer("Summarise this plan", mentor.ctx) : null;

  let body: ReactNode;
  if (messages.length === 0 && pending === null) {
    body = (
      <div className="space-y-6">
        {summary ? (
          <Paragraphs paragraphs={summary.paragraphs.slice(0, 1)} live={Boolean(plan)} onAction={onAction} className="text-text-secondary" />
        ) : (
          <AITextLoading texts={["Solving the plan", "Reading its hours", "Checking the figures"]} interval={1200}
            className="justify-start text-[15px] font-normal text-text-secondary" label="Solving the plan in your browser" />
        )}
        <div>
          <h2 className="mb-2.5 text-[13px] font-normal text-muted-foreground">Questions to start with</h2>
          <Suggestions questions={suggestedQuestions(mentor.ctx)} onAsk={ask} />
        </div>
      </div>
    );
  } else {
    body = (
      <div className="space-y-7">
        {messages.map((m) => m.role === "user" ? (
          <div key={m.id} className="flex scroll-mt-24 justify-end" data-role="user">
            <p className="max-w-[85%] rounded-[20px] rounded-br-md bg-[rgb(255_255_255/0.09)] px-4 py-2.5 text-[15px] leading-6">{m.text}</p>
          </div>
        ) : (
          <AnswerView key={m.id} msg={m} live={Boolean(plan) && m.plan === plan} onAction={onAction} />
        ))}
        {pending !== null && (
          <AITextLoading texts={mentor.solving ? ["Solving the new plan", "Reading its hours"] : ["Reading this plan", "Checking the figures", "Writing the answer"]}
            interval={900} className="justify-start text-[15px] font-normal text-text-secondary" label="EnerJeePT is answering" />
        )}
        {pending === null && lastAnswer?.reply && lastAnswer.reply.answer.followUps.length > 0 && (
          <div>
            <h2 className="sr-only">Follow-up questions</h2>
            <Suggestions questions={lastAnswer.reply.answer.followUps} onAsk={ask} />
          </div>
        )}
      </div>
    );
  }

  return (
    <section aria-label="EnerJeePT conversation" className={cn("glass-strong flex min-h-0 flex-col overflow-hidden rounded-[24px]", className)}>
      <header className="shrink-0 px-5 pb-4 pt-5 sm:px-6">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-[clamp(26px,2.3vw,34px)] font-light leading-none tracking-[-0.02em]">EnerJeePT</h1>
            <p className="mt-2 max-w-[60ch] text-[14px] leading-[1.55] text-text-secondary">
              Ask about the plan on screen. Every answer quotes that plan's own figures, checks them against it, and says when a question is outside the model.
            </p>
          </div>
          <ModePill hasModel={hasModel} />
        </div>
        <div className="mt-4 border-t border-hairline pt-4"><PlanBar mentor={mentor} /></div>
      </header>

      <MotionConfig reducedMotion="user">
        <div ref={scroller} className="relative min-h-0 flex-1 border-t border-hairline px-5 py-5 [scrollbar-width:thin] sm:px-6 lg:overflow-y-auto" aria-live="polite">
          {body}
        </div>
      </MotionConfig>

      <form className="shrink-0 border-t border-hairline px-4 py-3 sm:px-5"
        onSubmit={(e) => { e.preventDefault(); if (input.trim() && pending === null) { ask(input); setInput(""); } }}>
        <label htmlFor="mentor-question" className="sr-only">Your question about this plan</label>
        <div className="flex items-center gap-2 rounded-full border border-hairline-strong bg-[rgb(255_255_255/0.05)] py-1.5 pl-5 pr-1.5 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring">
          <input id="mentor-question" value={input} onChange={(e) => setInput(e.target.value)} maxLength={500} autoComplete="off"
            placeholder="Ask about this plan" data-testid="input-chat"
            className="h-9 min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-muted-foreground" />
          <button type="submit" disabled={!input.trim() || pending !== null} data-testid="button-send-message"
            className="h-9 shrink-0 rounded-full bg-primary px-5 text-[14px] font-medium text-primary-foreground transition-colors duration-150 hover:bg-primary-hover disabled:opacity-40">
            Ask
          </button>
        </div>
      </form>
    </section>
  );
}
