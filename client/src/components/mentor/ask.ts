// Asking EnerJeePT. With a server (not the static public build) the question goes to POST /api/chat,
// which uses a language model when one is configured. Demo mode answers in the browser from the
// plan's numbers; it is also the answer on any failure, so a visitor never sees an error.
import {
  answerText, checkFigures, classify, linkFigures, mentorAnswer,
  type FigureCheck, type MentorAnswer, type MentorContext,
} from "@shared/mentor";

const STATIC = import.meta.env.VITE_STATIC === "1";

export type AnswerMode = "demo" | "model";

export interface Reply {
  answer: MentorAnswer;
  mode: AnswerMode;
  check: FigureCheck;
}

/** Whether the server has a language model configured (from GET /api/regions); false in the static build. */
export async function serverHasModel(): Promise<boolean> {
  if (STATIC) return false;
  try {
    const res = await fetch("/api/regions");
    if (!res.ok) return false;
    const data = (await res.json()) as { mentorOnline?: boolean };
    return data.mentorOnline === true;
  } catch {
    return false;
  }
}

function demo(question: string, ctx: MentorContext | undefined): Reply {
  const answer = mentorAnswer(question, ctx);
  return { answer, mode: "demo", check: checkFigures(answerText(answer), ctx ?? {}) };
}

export async function ask(question: string, ctx: MentorContext | undefined): Promise<Reply> {
  if (STATIC || !ctx) return demo(question, ctx);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: question, context: ctx }),
      signal: controller.signal,
    });
    if (!res.ok) return demo(question, ctx);
    const data = (await res.json()) as { response?: unknown; mode?: unknown };
    if (data.mode !== "model" || typeof data.response !== "string" || !data.response.trim()) return demo(question, ctx);
    // A language model's answer: keep its words, tie its figures to the panels and check them.
    const local = mentorAnswer(question, ctx);
    const answer: MentorAnswer = {
      intent: classify(question, ctx).intent,
      outside: false,
      paragraphs: linkFigures(data.response, ctx),
      figure: local.figure,
      followUps: local.followUps,
    };
    return { answer, mode: "model", check: checkFigures(data.response, ctx) };
  } catch {
    return demo(question, ctx);
  } finally {
    clearTimeout(timer);
  }
}
