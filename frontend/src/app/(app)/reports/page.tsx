"use client";

import { ReportsScreen } from "@/features/reports/reports-screen";
import { useWorkspace } from "@/shell/workspace-provider";

export default function ReportsPage() {
  const { showToast } = useWorkspace();
  return <ReportsScreen onToast={showToast} />;
}
