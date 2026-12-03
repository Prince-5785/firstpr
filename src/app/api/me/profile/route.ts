import { json, readJson, requireUser, route } from "@/lib/http";
import { profileUpdateSchema } from "@/services/profile";

export const dynamic = "force-dynamic";

function view(user: {
  login: string;
  avatarUrl: string | null;
  email: string | null;
  emailVerifiedAt: Date | null;
  languages: string[];
  topics: string[];
  difficulty: string;
  publicProfile: boolean;
  digestOptIn: boolean;
  onboarded: boolean;
}) {
  const { login, avatarUrl, email, languages, topics, difficulty, publicProfile, digestOptIn, onboarded } =
    user;
  return {
    login,
    avatarUrl,
    email,
    emailVerified: user.emailVerifiedAt !== null,
    languages,
    topics,
    difficulty,
    publicProfile,
    digestOptIn,
    onboarded,
  };
}

/** GET returns the profile; `?detect=1` adds languages/topics detected from GitHub (SPEC F1). */
export const GET = route(async (req, { c }) => {
  const { user, gh } = await requireUser(c);
  const detect = new URL(req.url).searchParams.get("detect") === "1";
  return json({
    profile: view(user),
    detected: detect ? await c.services.profile.detectSkills(gh, user.login) : null,
  });
});

export const PATCH = route(async (req, { c }) => {
  const { user } = await requireUser(c);
  const input = await readJson(req, profileUpdateSchema);
  const { user: updated, confirmationSent } = await c.services.profile.update(user, input);
  return json({ profile: view(updated), confirmationSent });
});
