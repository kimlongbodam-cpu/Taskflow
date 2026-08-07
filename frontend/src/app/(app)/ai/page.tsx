"use client";

import { AiCenterScreen } from "@/features/ai/ai-center-screen";
import { useWorkspace } from "@/shell/workspace-provider";

export default function AiPage() {
  const { showToast } = useWorkspace();
  return <AiCenterScreen onToast={showToast} />;
}
