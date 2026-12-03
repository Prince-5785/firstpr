import { redirect } from "next/navigation";
import { getContainer } from "@/container";
import type { User } from "@/repositories/users";

/** The signed-in user for server components, or null. */
export async function pageUser(): Promise<User | null> {
  const c = await getContainer();
  const id = await c.sessionUserId();
  return id ? c.repos.users.getById(id) : null;
}

/** Redirects signed-out users to the landing page and new users to onboarding. */
export async function requirePageUser(opts: { allowNotOnboarded?: boolean } = {}): Promise<User> {
  const user = await pageUser();
  if (!user) redirect("/");
  if (!user.onboarded && !opts.allowNotOnboarded) redirect("/onboarding");
  return user;
}
