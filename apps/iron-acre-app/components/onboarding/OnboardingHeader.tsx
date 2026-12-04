import type { StepKey } from "./onboardingTypes";
import { STEPS, stepIndex } from "./onboardingUtils";
import PageIntro from "../iron-acre/PageIntro";

export default function OnboardingHeader({
  step,
  dirty,
  savedMsg,
}: {
  step: StepKey;
  dirty: boolean;
  savedMsg: string | null;
}) {
  const progressPct = ((stepIndex(step) + 1) / STEPS.length) * 100;

  return (
    <div className="container py-2" style={{ color: "#fff" }}>
      <PageIntro eyebrow="Getting started" title="Let’s tailor Iron Acre to you"
        description={`Step ${stepIndex(step) + 1} of ${STEPS.length}. Complete your setup so we can personalise training, nutrition and access.`}
        actions={<>
            {dirty ? <span className="ia-badge">Unsaved</span> : null}
            {!dirty && savedMsg ? <span className="ia-inline-note-success">{savedMsg}</span> : null}
          </>}>
        <div
          className="mt-3"
          role="progressbar"
          aria-label="Onboarding progress"
          aria-valuemin={0}
          aria-valuemax={STEPS.length}
          aria-valuenow={stepIndex(step) + 1}
          style={{
            height: 8,
            borderRadius: 999,
            background: "rgba(255,255,255,0.08)",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              width: `${progressPct}%`,
              height: "100%",
              background: "#f17829",
            }}
          />
        </div>
      </PageIntro>
    </div>
  );
}
