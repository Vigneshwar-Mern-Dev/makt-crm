import type { VoiceAgentSnapshot } from "@/app/lib/voice-agent-client";
import { VoiceAgentClient } from "./voice-agent-client";

type VoiceAgentViewProps = {
  role: "admin" | "user";
  snapshot: VoiceAgentSnapshot;
};

export function VoiceAgentView({ role, snapshot }: VoiceAgentViewProps) {
  return <VoiceAgentClient role={role} snapshot={snapshot} />;
}
