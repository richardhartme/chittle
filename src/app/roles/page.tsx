import { Suspense } from "react";

import { requireUser } from "@/lib/auth/session";
import { getProviderKeyHints } from "@/lib/provider-keys";
import { getSpeakerProfile, listTargetRoles } from "@/lib/roles";

import { NewTargetRoleForm } from "./new-target-role-form";
import { ProfileForm } from "./profile-form";
import { TargetRoleCard } from "./target-role-card";

export default function RolesPage() {
  return (
    <Suspense fallback={null}>
      <RolesContent />
    </Suspense>
  );
}

async function RolesContent() {
  const user = await requireUser();
  const [profile, roles, keyHints] = await Promise.all([
    getSpeakerProfile(user.id),
    listTargetRoles(user.id),
    getProviderKeyHints(user.id),
  ]);
  const hasAnthropicKey = "anthropic" in keyHints;

  return (
    <div className="stack">
      <div>
        <h1>Roles &amp; profile</h1>
        <p className="muted">
          Keep one reusable Resume / Background and save each Target Role you&apos;re interviewing for.
        </p>
      </div>

      <ProfileForm initialResumeText={profile?.resumeText ?? ""} />

      <NewTargetRoleForm hasAnthropicKey={hasAnthropicKey} />

      <section className="stack">
        <h2>Your Target Roles</h2>
        {roles.length === 0 ? (
          <p className="muted">No Target Roles saved yet. Add one above to extract or build its Role Brief.</p>
        ) : (
          roles.map((role) => <TargetRoleCard key={role.id} role={role} hasAnthropicKey={hasAnthropicKey} />)
        )}
      </section>
    </div>
  );
}
