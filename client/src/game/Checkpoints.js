import { checkpointPositions } from "./course.js";

export class Checkpoints {
  constructor(onCheckpoint) {
    this.current = 0;
    this.onCheckpoint = onCheckpoint;
  }

  update(position) {
    const next = this.current + 1;
    if (next >= checkpointPositions.length) return;
    const point = checkpointPositions[next];
    const near = Math.hypot(position.x - point.x, position.z - point.z) < 3.4;
    if (near && Math.abs(position.y - point.y) < 4.8) {
      this.current = next;
      this.onCheckpoint(point, next);
    }
  }

  get spawn() {
    return checkpointPositions[this.current];
  }

  get label() {
    return this.current === 0 ? checkpointPositions[0].label : checkpointPositions[this.current].label;
  }

  reset() {
    this.current = 0;
  }
}
