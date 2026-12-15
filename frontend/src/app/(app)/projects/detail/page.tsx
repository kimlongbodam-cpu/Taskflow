"use client";

import { Suspense } from "react";
import { ProjectDetailView } from "./view";

// The project id travels in the query string (`/projects/detail?id=…`) so the
// app can be exported as static files and served by the Worker.
export default function ProjectDetailPage() {
  return (
    <Suspense fallback={null}>
      <ProjectDetailView />
    </Suspense>
  );
}
