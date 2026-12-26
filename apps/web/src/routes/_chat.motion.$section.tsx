import { createFileRoute, notFound } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

const Analytics = lazy(() => import("../components/motion/analytics/MewqAnalytics"));

import { MotionLanding } from "../components/motion/MotionLanding";
import { MewqCommunity } from "../components/motion/MewqCommunity";
import { MewqVideoLibrary } from "../components/motion/MewqVideoLibrary";

export const Route = createFileRoute("/_chat/motion/$section")({
  beforeLoad: ({ params }) => {
    if (
      params.section !== "home" &&
      params.section !== "templates" &&
      params.section !== "skills" &&
      params.section !== "videos" &&
      params.section !== "analytics" &&
      params.section !== "start"
    )
      throw notFound();
    return { section: params.section } as const;
  },
  component: MotionCommunityRoute,
});

function MotionCommunityRoute() {
  const { section } = Route.useRouteContext();
  if (section === "home") return <MotionLanding />;
  if (section === "videos") return <MewqVideoLibrary />;
  if (section === "analytics")
    return (
      <Suspense fallback={null}>
        <Analytics />
      </Suspense>
    );
  return <MewqCommunity key={section} section={section} />;
}
