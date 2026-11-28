export const DIFFICULTIES = Object.freeze({
  easy: Object.freeze({
    label: "Easy",
    moveSpeed: 9.4,
    sprintSpeed: 13,
    jumpVelocity: 10,
    gravity: 18,
    movingSpeed: 0.62,
    spinnerSpeed: 0.7,
    vanishCycle: 6.8,
    vanishVisible: 5.7,
  }),
  moderate: Object.freeze({
    label: "Moderate",
    moveSpeed: 8.7,
    sprintSpeed: 12,
    jumpVelocity: 8.7,
    gravity: 22,
    movingSpeed: 0.85,
    spinnerSpeed: 1,
    vanishCycle: 5.4,
    vanishVisible: 4.2,
  }),
  hard: Object.freeze({
    label: "Hard",
    moveSpeed: 7.7,
    sprintSpeed: 10.5,
    jumpVelocity: 7.8,
    gravity: 26,
    movingSpeed: 1.22,
    spinnerSpeed: 1.35,
    vanishCycle: 4.4,
    vanishVisible: 2.8,
  }),
});

export function normalizeDifficulty(value) {
  return Object.hasOwn(DIFFICULTIES, value) ? value : "moderate";
}
