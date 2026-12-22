import { deleteAccount } from "@/app/account/actions";
import { SubmitButton } from "@/components/submit-button";

export function DeleteAccountForm({ confirmError = false }: { confirmError?: boolean }) {
  return (
    <form action={deleteAccount} className="card stack">
      <h2>Delete account</h2>
      <p className="muted">
        This deletes your account, Target Roles, Story Bank, recordings and their files. You can&apos;t undo it.
      </p>
      <label>
        Type your email address to confirm
        <input name="confirm" autoComplete="off" required />
      </label>
      {confirmError && <p className="error">That doesn&apos;t match your email address.</p>}
      <div>
        <SubmitButton className="danger" label="Delete my account" pendingLabel="Deleting…" />
      </div>
    </form>
  );
}
