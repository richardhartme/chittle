import Link from "next/link";

import { logout } from "@/app/auth/actions";
import { getCurrentUser } from "@/lib/auth/session";

import { NavMenu } from "./nav-menu";
import { ThemeToggle } from "./theme-toggle";

/**
 * The header's links: the app's pages when signed in, or the landing page's sections and the way to
 * sign in when signed out. Reads the session cookie, so render it inside <Suspense>.
 */
export async function SiteNav() {
  if (!(await getCurrentUser())) {
    return (
      <NavMenu>
        <Link href="/#how-it-works">How it works</Link>
        <Link href="/#scoring">Scoring</Link>
        <Link href="/#questions">Questions</Link>
        <Link href="/login">Sign in</Link>
        <ThemeToggle labelled />
      </NavMenu>
    );
  }

  return (
    <NavMenu>
      <Link href="/">Home</Link>
      <Link href="/practice">Practise</Link>
      <Link href="/stories">Stories</Link>
      <Link href="/roles">Roles</Link>
      <Link href="/library">Library</Link>
      <Link href="/account">Account</Link>
      <form action={logout}>
        <button className="link-button">Sign out</button>
      </form>
      {/* The menu's own theme button, for narrow screens, where the header's one is hidden. */}
      <ThemeToggle labelled />
    </NavMenu>
  );
}
