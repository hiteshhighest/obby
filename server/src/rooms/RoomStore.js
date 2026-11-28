function serializeRoom(room) {
  return JSON.stringify({
    ...room,
    players: [...room.players.entries()],
  });
}

function deserializeRoom(value) {
  const room = JSON.parse(value);
  room.players = new Map(room.players);
  return room;
}

function cloneRoom(room) {
  return deserializeRoom(serializeRoom(room));
}

export class MemoryRoomStore {
  constructor() {
    this.rooms = new Map();
  }

  async create(code, room) {
    if (this.rooms.has(code)) return false;
    this.rooms.set(code, { version: 0, room: cloneRoom(room) });
    return true;
  }

  async get(code) {
    const entry = this.rooms.get(code);
    return entry ? { version: entry.version, room: cloneRoom(entry.room) } : null;
  }

  async compareAndSet(code, version, room) {
    const entry = this.rooms.get(code);
    if (!entry || entry.version !== version) return false;
    if (room === null) {
      this.rooms.delete(code);
      return true;
    }
    this.rooms.set(code, { version: version + 1, room: cloneRoom(room) });
    return true;
  }
}

const CREATE_ROOM_SCRIPT = `-- CREATE_ROOM
if redis.call("EXISTS", KEYS[1]) == 1 then
  return 0
end
redis.call("HSET", KEYS[1], "state", ARGV[1], "version", 0)
redis.call("EXPIRE", KEYS[1], ARGV[2])
return 1
`;

const COMPARE_AND_SET_ROOM_SCRIPT = `-- COMPARE_AND_SET_ROOM
local current = redis.call("HGET", KEYS[1], "version")
if not current or tonumber(current) ~= tonumber(ARGV[1]) then
  return 0
end
if ARGV[2] == "delete" then
  redis.call("DEL", KEYS[1])
  return 1
end
redis.call("HSET", KEYS[1], "state", ARGV[3], "version", tonumber(ARGV[1]) + 1)
redis.call("EXPIRE", KEYS[1], ARGV[4])
return 1
`;

export class RedisRoomStore {
  constructor(redis, { keyPrefix = "skyrush:room:", ttlSeconds = 28_800 } = {}) {
    this.redis = redis;
    this.keyPrefix = keyPrefix;
    this.ttlSeconds = ttlSeconds;
  }

  key(code) {
    return `${this.keyPrefix}${code}`;
  }

  async create(code, room) {
    const result = await this.redis.eval(
      CREATE_ROOM_SCRIPT,
      1,
      this.key(code),
      serializeRoom(room),
      this.ttlSeconds,
    );
    return result === 1;
  }

  async get(code) {
    const [state, version] = await this.redis.hmget(this.key(code), "state", "version");
    if (state === null || version === null) return null;
    return { room: deserializeRoom(state), version: Number(version) };
  }

  async compareAndSet(code, version, room) {
    const deleteRoom = room === null;
    const result = await this.redis.eval(
      COMPARE_AND_SET_ROOM_SCRIPT,
      1,
      this.key(code),
      version,
      deleteRoom ? "delete" : "update",
      deleteRoom ? "" : serializeRoom(room),
      this.ttlSeconds,
    );
    return result === 1;
  }
}
