import { Suspense } from "react";

import { requireUser } from "@/lib/auth/session";
import { getProviderKeyHints, providerDetails, providers } from "@/lib/provider-keys";

import { DeleteAccountForm } from "./delete-account-form";
import { ProviderKeyForm } from "./provider-key-form";

export default function AccountPage({ searchParams }: PageProps<"/account">) {
  return (
    <Suspense fallback={null}>
      <Account searchParams={searchParams} />
    </Suspense>
  );
}

async function Account({ searchParams }: Pick<PageProps<"/account">, "searchParams">) {
  const user = await requireUser();
  const { error } = await searchParams;
  const hints = await getProviderKeyHints(user.id);

  return (
    <div className="stack">
      <h1>Account</h1>
      <p>
        Signed in as <strong>{user.email}</strong>
      </p>

      <section className="card stack">
        <h2>Provider keys</h2>
        <p className="muted">
          Chittle assesses your interview recordings and extracts Role Briefs with your own keys, so you pay the
          providers yourself. Create the keys in the{" "}
          <a href={providerDetails.deepgram.keysUrl} target="_blank" rel="noreferrer">
            Deepgram console
          </a>{" "}
          and the{" "}
          <a href={providerDetails.anthropic.keysUrl} target="_blank" rel="noreferrer">
            Claude Console
          </a>
          .
        </p>
        {providers.map((provider) => (
          <ProviderKeyForm
            key={provider}
            provider={provider}
            label={providerDetails[provider].label}
            hint={hints[provider] ?? null}
          />
        ))}
      </section>

      <DeleteAccountForm confirmError={error === "confirm"} />
    </div>
  );
}
