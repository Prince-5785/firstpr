import { OnboardingForm } from "@/components/OnboardingForm";
import { requirePageUser } from "../session";

export default async function OnboardingPage() {
  await requirePageUser({ allowNotOnboarded: true });
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-2xl font-bold">Your stack and interests</h1>
      <p className="text-zinc-600 dark:text-zinc-400">
        We read the languages of your public repos and the topics of repos you starred. Change anything that
        is wrong.
      </p>
      <OnboardingForm />
    </div>
  );
}
