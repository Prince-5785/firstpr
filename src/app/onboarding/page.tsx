import { OnboardingForm } from "@/components/OnboardingForm";
import { requirePageUser } from "../session";

export default async function OnboardingPage() {
  await requirePageUser({ allowNotOnboarded: true });
  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <header>
        <p className="kicker kicker-dot">Onboarding</p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-balance text-ink">
          Your stack and interests
        </h1>
        <p className="mt-2 text-muted">
          We read the languages of your public repos and the topics of repos you starred. Change anything that
          is wrong.
        </p>
      </header>
      <OnboardingForm />
    </div>
  );
}
