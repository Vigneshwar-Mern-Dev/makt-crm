import { requireOrgRole } from "@/app/lib/org-session";
import { fetchVoiceAgentSnapshot } from "@/app/lib/voice-agent-client";
import { isVoiceAgentEnabledForOrg } from "@/app/lib/voice-agent-actions";
import { VoiceAgentView } from "../../components/voice-agent-view";

export const dynamic = "force-dynamic";

export default async function AdminVoiceAgentPage() {
  const { user, org } = await requireOrgRole("ADMIN");
  const allowed = await isVoiceAgentEnabledForOrg(org, user);
  const snapshot = allowed
    ? await fetchVoiceAgentSnapshot(25)
    : { configured: false, baseUrl: null, online: false, error: null, health: null, results: [] };
  return <VoiceAgentView role="admin" snapshot={snapshot} />;
}
