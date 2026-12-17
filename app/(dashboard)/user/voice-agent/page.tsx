import { requireOrgUser } from "@/app/lib/org-session";
import { fetchVoiceAgentSnapshot } from "@/app/lib/voice-agent-client";
import { isVoiceAgentEnabledForOrg } from "@/app/lib/voice-agent-actions";
import { VoiceAgentView } from "../../components/voice-agent-view";

export const dynamic = "force-dynamic";

export default async function UserVoiceAgentPage() {
  const { user, org } = await requireOrgUser();
  const allowed = await isVoiceAgentEnabledForOrg(org, user);
  const snapshot = allowed
    ? await fetchVoiceAgentSnapshot(25)
    : { configured: false, baseUrl: null, online: false, error: null, health: null, results: [] };
  return <VoiceAgentView role="user" snapshot={snapshot} />;
}
