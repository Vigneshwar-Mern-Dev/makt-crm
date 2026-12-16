import { fetchVoiceAgentSnapshot } from "@/app/lib/voice-agent-client";
import { VoiceAgentView } from "../../components/voice-agent-view";

export const dynamic = "force-dynamic";

export default async function AdminVoiceAgentPage() {
  const snapshot = await fetchVoiceAgentSnapshot(25);
  return <VoiceAgentView role="admin" snapshot={snapshot} />;
}
