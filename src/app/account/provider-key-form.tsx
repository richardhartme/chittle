"use client";

import { useActionState, useState } from "react";

import { removeProviderKey, saveProviderKey, setActiveLlmProvider } from "@/app/account/actions";
import type { Provider } from "@/db/schema";
import type { SaveActionState } from "@/lib/forms";

type Props = {
  provider: Provider;
  label: string;
  /** Last four characters of the saved key, or null if none is saved. The full key never reaches the client. */
  hint: string | null;
  /** True when this AI provider is currently active for the speaker. */
  isActive?: boolean;
  /** True when both AI provider keys are saved and this one can be switched to active. */
  canActivate?: boolean;
};

type EditFormProps = {
  provider: Provider;
  label: string;
  isActive?: boolean;
  onCancel?: () => void;
  onSaved: () => void;
};

function ProviderKeyHeading({ label, isActive }: { label: string; isActive?: boolean }) {
  return (
    <div className="provider-key-header row">
      <h4>{label}</h4>
      {isActive && <span className="tag provider-active-badge">Active</span>}
    </div>
  );
}

function ProviderKeyEditForm({ provider, label, isActive, onCancel, onSaved }: EditFormProps) {
  const [state, action, pending] = useActionState(async (prev: SaveActionState, formData: FormData) => {
    const result = await saveProviderKey(prev, formData);
    if (result?.saved) onSaved();
    return result;
  }, undefined);

  return (
    <form action={action} className={`provider-key stack${isActive ? " active" : ""}`}>
      <ProviderKeyHeading label={label} isActive={isActive} />
      <input type="hidden" name="provider" value={provider} />
      <label>
        {label} key
        <input name="key" type="password" autoComplete="off" spellCheck={false} required />
      </label>
      {state?.error && (
        <p className="error" role="alert">
          {state.error}
        </p>
      )}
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

export function ProviderKeyForm({ provider, label, hint, isActive = false, canActivate = false }: Props) {
  const [editing, setEditing] = useState(false);
  const [switchState, switchAction, switchPending] = useActionState(setActiveLlmProvider, undefined);

  if (hint && !editing) {
    return (
      <div className={`provider-key stack${isActive ? " active" : ""}`}>
        <ProviderKeyHeading label={label} isActive={isActive} />
        <p>
          Saved, ending in <strong>{hint}</strong>
        </p>
        {switchState?.error && (
          <p className="error" role="alert">
            {switchState.error}
          </p>
        )}
        <div className="row">
          {canActivate && (
            <form action={switchAction}>
              <input type="hidden" name="provider" value={provider} />
              <button className="primary" disabled={switchPending}>
                {switchPending ? "Switching…" : "Use as active"}
              </button>
            </form>
          )}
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
      isActive={isActive}
      onCancel={hint ? () => setEditing(false) : undefined}
      onSaved={() => setEditing(false)}
    />
  );
}
