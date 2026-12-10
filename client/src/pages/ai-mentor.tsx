// EnerJeePT: ask about the plan on screen. The conversation sits in the middle over the region's map;
// the plan's own graphs sit either side and answer back: a figure hovered in an answer lights the same
// figure in a panel, and a figure clicked in a panel is asked about.
import { useEffect, useMemo, useRef, useState } from "react";
import { REGIONS } from "@shared/model/regions";
import type { MentorAction } from "@shared/mentor";
import { MapBackdrop } from "@/components/map/MapBackdrop";
import { REGION_VIEWS, type CameraView } from "@/components/map/map-style";
import { ChatPanel, useConversation } from "@/components/mentor/Conversation";
import { LeftPanels, RightPanels } from "@/components/mentor/SidePanels";
import { HighlightProvider } from "@/components/mentor/highlight";
import { serverHasModel } from "@/components/mentor/ask";
import { useMentorPlan } from "@/components/mentor/use-mentor-plan";

const base = import.meta.env.BASE_URL;

function viewFor(name: string): CameraView {
  const v = REGION_VIEWS[name];
  if (v) return v;
  const r = REGIONS.find((x) => x.name === name) ?? REGIONS[0];
  return { center: [r.lon, r.lat], zoom: 9.8, pitch: 60, bearing: 0 };
}

export default function MentorPage() {
  const mentor = useMentorPlan();
  const convo = useConversation(mentor);
  const [hasModel, setHasModel] = useState(false);
  const [week, setWeek] = useState(1);
  const firstRegion = useRef(mentor.request.region);
  const question = useRef<string | null>(new URLSearchParams(window.location.search).get("q"));
  const markers = useMemo(() => REGIONS.map((r) => ({ id: r.name, lon: r.lon, lat: r.lat, title: r.name })), []);

  useEffect(() => { serverHasModel().then(setHasModel); }, []);

  // A link can open the page with a question (?q=...): ask it once the plan is ready.
  const ready = Boolean(mentor.ctx) && !mentor.solving;
  useEffect(() => {
    if (!ready || !question.current) return;
    convo.ask(question.current);
    question.current = null;
    const p = new URLSearchParams(window.location.search);
    p.delete("q");
    window.history.replaceState(null, "", `${window.location.pathname}?${p.toString()}`);
  }, [ready, convo.ask]); // eslint-disable-line react-hooks/exhaustive-deps

  const onAction = (a: MentorAction) => {
    if (a.type === "region") mentor.setRegion(a.region);
    else if (a.type === "weight") mentor.setWeight(a.weight);
    else mentor.setAllowed({ ...mentor.request.allowed, [a.tech]: !mentor.request.allowed[a.tech] });
  };

  const region = mentor.request.region;
  const plan = mentor.solved?.plan ?? null;

  return (
    <HighlightProvider>
      <main>
        <MapBackdrop
          view={viewFor(region)}
          markers={markers}
          activeId={region}
          onMarkerClick={mentor.setRegion}
          // Held still: large glass panels cover most of it, and a turning map would make every frame
          // re-blur them all. It still flies to each new region.
          orbit={false}
          poster={REGIONS.some((r) => r.name === firstRegion.current) ? `${base}hero/map-${firstRegion.current.toLowerCase()}.webp` : undefined}
          dimTop={0.28}
          dimScrolled={0.66}
          dimAfterPx={600}
        />

        <div className="relative z-10 mx-auto max-w-[1440px] px-4 pb-16 pt-24 sm:px-8 lg:px-10">
          <div className="grid items-start gap-3.5 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[300px_minmax(0,1fr)_300px]">
            <ChatPanel mentor={mentor} convo={convo} hasModel={hasModel} onAction={onAction}
              className="min-h-[70svh] lg:sticky lg:top-24 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:h-[calc(100svh-7.5rem)] lg:min-h-[600px] xl:col-start-2 xl:row-span-1" />
            <RightPanels ctx={mentor.ctx} onAsk={convo.ask} solving={mentor.solving}
              className="lg:col-start-2 lg:row-start-1 xl:col-start-3" />
            <LeftPanels plan={plan} ctx={mentor.ctx} week={week} onWeek={setWeek} onAsk={convo.ask} solving={mentor.solving}
              className="lg:col-start-2 lg:row-start-2 xl:col-start-1 xl:row-start-1" />
          </div>
        </div>
      </main>
    </HighlightProvider>
  );
}
