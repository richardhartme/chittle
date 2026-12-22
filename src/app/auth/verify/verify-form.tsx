import { verifyLoginLink } from "@/app/auth/actions";
import { SubmitButton } from "@/components/submit-button";

export function VerifyForm({ token }: { token: string }) {
  return (
    <form action={verifyLoginLink} className="card stack">
      <h1>Finish signing in</h1>
      <input type="hidden" name="token" value={token} />
      <div>
        <SubmitButton className="primary" label="Sign in to Chittle" pendingLabel="Signing in…" />
      </div>
    </form>
  );
}
