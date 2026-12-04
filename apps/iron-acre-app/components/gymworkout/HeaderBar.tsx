// File: components/gymworkout/HeaderBar.tsx

import React from "react";
import BackButton from "../navigation/BackButton";
import SessionTimer from "./SessionTimer";

export default function HeaderBar({
  workoutName,
  volumeKg,
  loggedSetCount,
  isCompleted,
  onFinish,
  finishDisabled,
  weekStartKey,
  weekEndKey,
}: {
  workoutName: string;
  volumeKg: number;
  loggedSetCount: number;
  isCompleted: boolean;
  onFinish: () => void;
  finishDisabled: boolean;
  weekStartKey: string;
  weekEndKey: string;
}) {
  return (
    <>
      <div className="d-flex justify-content-between align-items-start gap-2 mb-2">
        <div style={{ flexShrink: 0 }}>
          <BackButton />
        </div>

        <div className="flex-fill" style={{ minWidth: 0 }}>
          <div className="ia-kicker mb-1">Training session</div>
          <h1 className="mb-1 text-2xl font-bold" style={{ lineHeight: 1.1, overflowWrap: "anywhere" }}>
            {workoutName}
          </h1>

          <div className="text-dim small">
            Volume {volumeKg} kg • Sets {loggedSetCount}
          </div>

          <div className="mt-2">
            <SessionTimer />
          </div>
        </div>

        <button
          type="button"
          className="ia-btn ia-btn-primary"
          onClick={onFinish}
          disabled={finishDisabled}
        >
          {isCompleted ? "Edit" : "Finish"}
        </button>
      </div>

      <div className="text-dim small mb-3">
        Week window <span className="fw-semibold">{weekStartKey}</span> →{" "}
        <span className="fw-semibold">{weekEndKey}</span>
      </div>
    </>
  );
}
