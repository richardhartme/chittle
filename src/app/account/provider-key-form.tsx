"use client";

import { useActionState, useState } from "react";

import { removeProviderKey, saveProviderKey } from "@/app/account/actions";
import type { Provider } from "@/db/schema";
import type { SaveActionState } from "@/lib/forms";

type Props = {
  provider: Provider;
  label: string;
  /** Last four characters of the saved key, or null if none is saved. The full key never reaches the client. */
  hint: string | null;
};

type EditFormProps = {
  provider: Provider;
  label: string;
  onCancel?: () => void;
  onSaved: () => void;
};

function ProviderKeyEditForm({ provider, label, onCancel, onSaved }: EditFormProps) {
  const [state, action, pending] = useActionState(async (prev: SaveActionState, formData: FormData) => {
    const result = await saveProviderKey(prev, formData);
    if (result?.saved) onSaved();
    return result;
  }, undefined);

  return (
    <form action={action} className="provider-key stack">
      <h3>{label}</h3>
      <input type="hidden" name="provider" value={provider} />
      <label>
        {label} key
        <input name="key" type="password" autoComplete="off" spellCheck={false} required />
      </label>
      {state?.error && <p className="error">{state.error}</p>}
      <div className="row">
        <button className="primary" disabled={pending}>
          {pending ? "Checking…" : "Save"}
        </button>
        {onCancel && (
          <button type="button" className="link-button" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

export function ProviderKeyForm({ provider, label, hint }: Props) {
  const [editing, setEditing] = useState(false);

  if (hint && !editing) {
    return (
      <div className="provider-key stack">
        <h3>{label}</h3>
        <p>
          Saved, ending in <strong>{hint}</strong>
        </p>
        <div className="row">
          <button type="button" onClick={() => setEditing(true)}>
            Replace
          </button>
          <form action={removeProviderKey}>
            <input type="hidden" name="provider" value={provider} />
            <button className="danger">Remove</button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <ProviderKeyEditForm
      provider={provider}
      label={label}
      onCancel={hint ? () => setEditing(false) : undefined}
      onSaved={() => setEditing(false)}
    />
  );
}
