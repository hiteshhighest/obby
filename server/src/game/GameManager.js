const CHECKPOINTS = [
  { x: 0, y: 0.86, z: 0 },
  { x: 0, y: 2.01, z: 41 },
  { x: 0, y: 3.06, z: 68 },
  { x: 0, y: 3.76, z: 90 },
  { x: 0, y: 4.06, z: 112 },
  { x: 0, y: 5.06, z: 140 },
  { x: 0, y: 5.76, z: 183 },
  { x: 0, y: 6.46, z: 216 },
  { x: 0, y: 7.46, z: 244 },
];
const FINISH = { x: 0, y: 8.51, z: 280 };

function distanceXZ(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export class GameManager {
  prepare(room, now = Date.now()) {
    room.startedAt = null;
    room.countdownEndsAt = now + 3000;
    room.countdownValue = null;
    room.status = "countdown";
    for (const player of room.players.values()) {
      player.lastSeenAt = now;
      player.position = { ...CHECKPOINTS[0] };
      player.checkpoint = 0;
      player.progress = 0;
      player.finished = false;
      player.finishTime = null;
      player.airborne = false;
      player.lastAcceptedAt = now;
      player.lastAcceptedPosition = { ...CHECKPOINTS[0] };
      player.lastRespawnAt = 0;
    }
  }

  start(room, now = Date.now()) {
    room.status = "racing";
    room.startedAt = now;
    room.countdownEndsAt = null;
    room.countdownValue = null;
    for (const player of room.players.values()) {
      player.lastAcceptedAt = now;
      player.lastAcceptedPosition = { ...player.position };
    }
  }

  advanceCountdown(room, now = Date.now()) {
    if (room.status !== "countdown" || !Number.isFinite(room.countdownEndsAt)) return null;
    const count = Math.ceil((room.countdownEndsAt - now) / 1000);
    if (count > 0) {
      if (room.countdownValue === count) return null;
      room.countdownValue = count;
      return { type: "tick", count };
    }

    this.start(room, now);
    return { type: "started", startedAt: now };
  }

  acceptPosition(room, player, input, now = Date.now()) {
    const { x, y, z } = input ?? {};
    if (![x, y, z].every(Number.isFinite)) return { accepted: false };
    if (Math.abs(x) > 40 || y < -30 || y > 45 || z < -20 || z > 320) return { accepted: false };
    if (player.finished || room.status !== "racing") return { accepted: false };

    const elapsed = Math.min(1, (now - player.lastAcceptedAt) / 1000);
    if (elapsed < 0.045) return { accepted: false };
    const next = { x, y, z };
    const horizontalDistance = distanceXZ(player.lastAcceptedPosition, next);
    if (horizontalDistance > 11.5 * elapsed + 0.55) return { accepted: false };
    if (Math.abs(y - player.lastAcceptedPosition.y) > 30 * elapsed + 1.3) return { accepted: false };

    player.position = next;
    player.lastSeenAt = now;
    player.lastAcceptedPosition = next;
    player.lastAcceptedAt = now;
    player.airborne = Boolean(input.airborne);

    let checkpointReached = null;
    const nextCheckpoint = player.checkpoint + 1;
    if (nextCheckpoint < CHECKPOINTS.length) {
      const checkpoint = CHECKPOINTS[nextCheckpoint];
      if (distanceXZ(next, checkpoint) < 4.2 && Math.abs(y - checkpoint.y) < 3.2) {
        player.checkpoint = nextCheckpoint;
        checkpointReached = nextCheckpoint;
      }
    }
    player.progress = Math.max(player.progress, Math.min(0.99, Math.max(0, z / FINISH.z)));

    let finished = false;
    if (
      player.checkpoint === CHECKPOINTS.length - 1
      && distanceXZ(next, FINISH) < 5.2
      && Math.abs(y - FINISH.y) < 3.5
    ) {
      player.finished = true;
      player.finishTime = Math.max(0, (now - room.startedAt) / 1000);
      player.progress = 1;
      finished = true;
      if ([...room.players.values()].every((candidate) => candidate.finished)) room.status = "ended";
    }

    return { accepted: true, checkpointReached, finished };
  }

  respawn(room, player, now = Date.now()) {
    if (room.status !== "racing" || player.finished || now - player.lastRespawnAt < 1000) return null;
    const spawn = { ...CHECKPOINTS[player.checkpoint] };
    player.position = spawn;
    player.lastAcceptedPosition = { ...spawn };
    player.lastAcceptedAt = now;
    player.airborne = false;
    player.lastRespawnAt = now;
    return { position: spawn, checkpointIndex: player.checkpoint };
  }

  leaderboard(room, now = Date.now()) {
    const elapsed = room.startedAt ? Math.max(0, (now - room.startedAt) / 1000) : 0;
    return [...room.players.values()]
      .map((player) => ({
        id: player.id,
        name: player.name,
        color: player.color,
        progress: player.progress,
        checkpoint: player.checkpoint,
        finished: player.finished,
        finishTime: player.finishTime,
        connected: player.connected,
        elapsed: player.finished ? player.finishTime : elapsed,
      }))
      .sort((a, b) => {
        if (a.finished !== b.finished) return a.finished ? -1 : 1;
        if (a.finished) return a.finishTime - b.finishTime;
        return b.progress - a.progress;
      });
  }
}
