import { VoiceAgentView } from "../../components/voice-agent-view";

export const dynamic = "force-dynamic";

export default function UserVoiceAgentPage() {
  const externalUrl = process.env.VOICE_AGENT_URL ?? process.env.NEXT_PUBLIC_VOICE_AGENT_URL ?? null;
  return <VoiceAgentView role="user" externalUrl={externalUrl} />;
}
