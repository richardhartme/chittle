import { Suspense } from "react";

import { requireUser } from "@/lib/auth/session";
import { getActiveLlmProvider, getProviderKeyHints, llmProviders, providerDetails } from "@/lib/provider-keys";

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
  const [hints, activeLlmProvider] = await Promise.all([getProviderKeyHints(user.id), getActiveLlmProvider(user.id)]);
  const hasBothLlmKeys = llmProviders.every((p) => p in hints);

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
          providers yourself.
        </p>

        <div className="provider-group stack">
          <h3>Transcription</h3>
          <p className="muted">
            Required for every assessment. Chittle uses Deepgram for word timings and recognition confidence. Create a
            key in the{" "}
            <a href={providerDetails.deepgram.keysUrl} target="_blank" rel="noreferrer">
              Deepgram console
            </a>
            .
          </p>
          <ProviderKeyForm provider="deepgram" label={providerDetails.deepgram.label} hint={hints.deepgram ?? null} />
        </div>

        <div className="provider-group stack">
          <h3>AI provider</h3>
          <p className="muted">
            Save one AI provider key —{" "}
            <a href={providerDetails.anthropic.keysUrl} target="_blank" rel="noreferrer">
              Anthropic (Claude Console)
            </a>{" "}
            or{" "}
            <a href={providerDetails.openai.keysUrl} target="_blank" rel="noreferrer">
              OpenAI
            </a>{" "}
            — for Assessment, Progress insight, Role Brief extraction, and role-tailored questions. Save both to switch
            between them whenever you like.
          </p>
          {llmProviders.map((llm) => (
            <ProviderKeyForm
              key={llm}
              provider={llm}
              label={providerDetails[llm].label}
              hint={hints[llm] ?? null}
              isActive={activeLlmProvider === llm}
              canActivate={hasBothLlmKeys && activeLlmProvider !== llm}
            />
          ))}
        </div>
      </section>

      <DeleteAccountForm confirmError={error === "confirm"} />
    </div>
  );
}
