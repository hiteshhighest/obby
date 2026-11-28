function serializeRoom(room) {
  return JSON.stringify({
    ...room,
    players: [...room.players.entries()],
  });
}

function deserializeRoom(value) {
  const room = JSON.parse(value);
  room.players = new Map(room.players);
  for (const player of room.players.values()) {
    if (typeof player.connected !== "boolean") player.connected = true;
    if (player.disconnectedUntil === undefined) player.disconnectedUntil = null;
    if (player.reconnectTokenHash === undefined) player.reconnectTokenHash = null;
    if (!Number.isFinite(player.lastSeenAt)) player.lastSeenAt = player.lastAcceptedAt ?? Date.now();
  }
  return room;
}

function cloneRoom(room) {
  return deserializeRoom(serializeRoom(room));
}

export class MemoryRoomStore {
  constructor() {
    this.rooms = new Map();
    this.reconnectTokens = new Map();
    this.disconnected = new Map();
  }

  async create(code, room) {
    if (this.rooms.has(code)) return false;
    this.rooms.set(code, { version: 0, room: cloneRoom(room) });
    this.syncIndexes(null, room);
    return true;
  }

  async get(code) {
    const entry = this.rooms.get(code);
    return entry ? { version: entry.version, room: cloneRoom(entry.room) } : null;
  }

  async compareAndSet(code, version, room, now = Date.now()) {
    const entry = this.rooms.get(code);
    if (!entry || entry.version !== version) return false;
    this.syncIndexes(entry.room, room);
    if (room === null) {
      this.rooms.delete(code);
      return true;
    }
    this.rooms.set(code, { version: version + 1, room: cloneRoom(room) });
    return true;
  }

  async findByReconnectTokenHash(tokenHash) {
    return this.reconnectTokens.get(tokenHash) ?? null;
  }

  async listExpiredDisconnected(now, limit = 100) {
    return [...this.disconnected.entries()]
      .filter(([, disconnectedUntil]) => disconnectedUntil <= now)
      .slice(0, limit)
      .map(([member]) => {
        const [code, playerId] = JSON.parse(member);
        return { code, playerId };
      });
  }

  async removeDisconnectedRef(code, playerId) {
    this.disconnected.delete(JSON.stringify([code, playerId]));
  }

  syncIndexes(previousRoom, nextRoom) {
    for (const [playerId, player] of previousRoom?.players ?? []) {
      if (player.reconnectTokenHash) this.reconnectTokens.delete(player.reconnectTokenHash);
      this.disconnected.delete(JSON.stringify([previousRoom.code, playerId]));
    }
    for (const [playerId, player] of nextRoom?.players ?? []) {
      if (player.reconnectTokenHash) {
        this.reconnectTokens.set(player.reconnectTokenHash, { code: nextRoom.code, playerId });
      }
      if (player.disconnectedUntil !== null && player.disconnectedUntil !== undefined) {
        this.disconnected.set(
          JSON.stringify([nextRoom.code, playerId]),
          player.disconnectedUntil,
        );
      }
    }
  }
}

const CREATE_ROOM_SCRIPT = `-- CREATE_ROOM
if redis.call("EXISTS", KEYS[1]) == 1 then
  return 0
end
redis.call("HSET", KEYS[1], "state", ARGV[1], "version", 0)
redis.call("EXPIRE", KEYS[1], ARGV[2])
local room = cjson.decode(ARGV[1])
for _, entry in ipairs(room.players) do
  local playerId = entry[1]
  local player = entry[2]
  if player.reconnectTokenHash and player.reconnectTokenHash ~= cjson.null then
    local tokenKey = ARGV[3] .. player.reconnectTokenHash
    local mapping = cjson.encode({ code = room.code, playerId = playerId })
    redis.call("SET", tokenKey, mapping, "EX", ARGV[2])
  end
end
return 1
`;

const COMPARE_AND_SET_ROOM_SCRIPT = `-- COMPARE_AND_SET_ROOM
local current = redis.call("HGET", KEYS[1], "version")
if not current or tonumber(current) ~= tonumber(ARGV[1]) then
  return 0
end
local oldState = redis.call("HGET", KEYS[1], "state")
local function syncIndexes(previous, nextState)
  local oldRoom = cjson.decode(previous)
  local newRoom = nextState and cjson.decode(nextState) or nil
  local newPlayers = {}
  if newRoom then
    for _, entry in ipairs(newRoom.players) do
      newPlayers[entry[1]] = entry[2]
    end
  end
  for _, entry in ipairs(oldRoom.players) do
    local playerId = entry[1]
    local player = entry[2]
    local currentPlayer = newPlayers[playerId]
    if not currentPlayer or currentPlayer.reconnectTokenHash ~= player.reconnectTokenHash then
      if player.reconnectTokenHash and player.reconnectTokenHash ~= cjson.null then
        redis.call("DEL", ARGV[4] .. player.reconnectTokenHash)
      end
    end
    redis.call("ZREM", KEYS[2], cjson.encode({ oldRoom.code, playerId }))
  end
  if newRoom then
    for playerId, player in pairs(newPlayers) do
      if player.reconnectTokenHash and player.reconnectTokenHash ~= cjson.null then
        local tokenKey = ARGV[4] .. player.reconnectTokenHash
        local mapping = cjson.encode({ code = newRoom.code, playerId = playerId })
        local deadline = player.disconnectedUntil
        if deadline and deadline ~= cjson.null and tonumber(deadline) > tonumber(ARGV[5]) then
          local remaining = math.max(1, math.ceil((tonumber(deadline) - tonumber(ARGV[5])) / 1000))
          redis.call("SET", tokenKey, mapping, "EX", remaining)
          redis.call("ZADD", KEYS[2], tonumber(deadline), cjson.encode({ newRoom.code, playerId }))
          redis.call("EXPIRE", KEYS[2], 86400)
        else
          redis.call("SET", tokenKey, mapping, "EX", ARGV[3])
        end
      end
    end
  end
end
if ARGV[2] == "delete" then
  syncIndexes(oldState, nil)
  redis.call("DEL", KEYS[1])
  return 1
end
syncIndexes(oldState, ARGV[2])
redis.call("HSET", KEYS[1], "state", ARGV[2], "version", tonumber(ARGV[1]) + 1)
redis.call("EXPIRE", KEYS[1], ARGV[3])
return 1
`;

export class RedisRoomStore {
  constructor(redis, { keyPrefix = "skyrush:{rooms}:", ttlSeconds = 28_800 } = {}) {
    this.redis = redis;
    this.keyPrefix = keyPrefix;
    this.ttlSeconds = ttlSeconds;
  }

  key(code) {
    return `${this.keyPrefix}room:${code}`;
  }

  get disconnectedKey() {
    return `${this.keyPrefix}disconnected`;
  }

  tokenKey(tokenHash) {
    return `${this.keyPrefix}token:${tokenHash}`;
  }

  async create(code, room) {
    const result = await this.redis.eval(
      CREATE_ROOM_SCRIPT,
      2,
      this.key(code),
      this.disconnectedKey,
      serializeRoom(room),
      this.ttlSeconds,
      `${this.keyPrefix}token:`,
    );
    return result === 1;
  }

  async get(code) {
    const [state, version] = await this.redis.hmget(this.key(code), "state", "version");
    if (state === null || version === null) return null;
    return { room: deserializeRoom(state), version: Number(version) };
  }

  async compareAndSet(code, version, room, now = Date.now()) {
    const deleteRoom = room === null;
    const result = await this.redis.eval(
      COMPARE_AND_SET_ROOM_SCRIPT,
      2,
      this.key(code),
      this.disconnectedKey,
      version,
      deleteRoom ? "delete" : serializeRoom(room),
      this.ttlSeconds,
      `${this.keyPrefix}token:`,
      now,
    );
    return result === 1;
  }

  async findByReconnectTokenHash(tokenHash) {
    const mapping = await this.redis.get(this.tokenKey(tokenHash));
    if (!mapping) return null;
    return JSON.parse(mapping);
  }

  async listExpiredDisconnected(now, limit = 100) {
    const expired = await this.redis.zrangebyscore(
      this.disconnectedKey,
      "-inf",
      now,
      "LIMIT",
      0,
      limit,
    );
    return expired.map((member) => {
      const [code, playerId] = JSON.parse(member);
      return { code, playerId };
    });
  }

  async removeDisconnectedRef(code, playerId) {
    await this.redis.zrem(this.disconnectedKey, JSON.stringify([code, playerId]));
  }
}
