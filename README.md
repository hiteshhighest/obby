# SkyRush 3D

SkyRush 3D is a browser-based, third-person obstacle-course racer built with Three.js, Rapier, Vite, Express, and Socket.IO. The course is generated from procedural geometry; no external game assets or database are required.

## Requirements

- Node.js 20.19+ or 22.12+
- npm
- A desktop browser with WebGL enabled

## Install

Open two terminals from the project root:

```powershell
cd server
npm install
Copy-Item .env.example .env
```

```powershell
cd client
npm install
Copy-Item .env.example .env
```

The client uses `VITE_SERVER_URL` to find the Socket.IO server. The server uses `PORT`, `CLIENT_ORIGIN`, and optionally `REDIS_URL`. Without `REDIS_URL`, local development uses in-memory room state; Vercel requires Redis for shared rooms and cross-instance broadcasting.

## Run locally

Start the multiplayer server:

```powershell
cd server
npm run dev
```

Start the Vite client in a second terminal:

```powershell
cd client
npm run dev
```

Open the Vite URL printed in the client terminal (normally `http://localhost:5173`). Create a room, copy its four-character code, then join it from another browser window or device on the same network. The host can start the countdown from the lobby. For another device on a LAN, set `VITE_SERVER_URL` to the server computer's reachable address and set `CLIENT_ORIGIN` to the client origin.

## Controls

- **W / S**: move forward / back; **A / D**: move left / right relative to the camera. Arrow keys also move.
- **Space**: jump
- **Shift**: run
- **Mouse**: orbit the third-person camera (click the game to capture the mouse)
- **Escape**: pause or release the mouse

The extended course has eight beacon checkpoints across nine progressively harder stages, with jump pads, increasingly narrow bridges, moving platforms, rotating sweeper beams, timed disappearing platforms, and a finish island high above the clouds. Falling below the course requests a server-approved respawn at the last checkpoint.

## Settings and difficulty

Open **Settings** from the main menu to choose Easy, Moderate, or Hard, adjust mouse look sensitivity and field of view, invert vertical camera look, and toggle camera bob. Settings persist in the browser. Difficulty is chosen by the room host and shared with everyone in the room. It changes movement and jump tuning as well as moving-platform, rotating-beam, and disappearing-platform timing.

## Multiplayer and validation

Rooms hold up to eight connected players. The server owns room membership, host permissions, race countdowns, checkpoint advancement, fall respawns, finish eligibility, and race times. Client position updates are checked for finite coordinates, world bounds, and plausible movement before they are relayed or used to advance a checkpoint or finish. Remote runners are interpolated between accepted updates. A finished player can return to the room while other racers finish.

## Verify

```powershell
cd server
npm test
```

Run client control and difficulty tests with:

```powershell
cd client
npm test
```

Create a production client bundle with:

```powershell
cd client
npm run build
```

The local server exposes `GET /health`; on Vercel use `GET /api/socket-io/health`.

## Deploy to Vercel

Deploy this repository as two Vercel projects:

1. **Client:** Set the project root to `client`, use the Vite build command `npm run build`, and publish `dist`. Set `VITE_SERVER_URL` to the deployed backend origin before building the client.
2. **Backend:** Set the project root to `server`. The function at `/api/socket-io` serves Express health checks and Socket.IO at `/api/socket-io/socket.io`. `server/vercel.json` sets a 300-second function duration.

Provision a Redis database through the Vercel Marketplace (for example, Upstash Redis) and add its native Redis connection URL as `REDIS_URL` to the backend project's environment. The Socket.IO Redis adapter uses Redis Pub/Sub for cross-instance broadcasts; the same Redis service stores authoritative room and race state. An HTTP-only Redis REST URL is not sufficient for the adapter—use the provider's `redis://` or `rediss://` connection URL with Pub/Sub support.

Set `CLIENT_ORIGIN` on the backend to the exact deployed client origin (for example, `https://your-game.vercel.app`). Set `VITE_SERVER_URL` on the client to the backend origin (for example, `https://your-game-server.vercel.app`). Rebuild/redeploy the client after changing `VITE_SERVER_URL`, because Vite embeds it at build time. Vercel supplies the function runtime; `PORT` is only used by the local launcher.

Add these variables to the backend's Production and Preview environments, and configure the client origin for each environment (comma-separated exact origins are accepted). Confirm Fluid Compute is enabled for the backend project, as Vercel WebSockets require it. The included function duration is 300 seconds; raising it requires a plan that supports a higher limit and a matching change to `server/vercel.json`.

For local development, `server/.env.example` leaves `REDIS_URL` blank and uses the in-memory room store. This is suitable for a single local backend process, not for multi-instance testing.

**Reconnect limitation:** Vercel closes WebSockets when their function reaches its configured maximum duration. Player reconnect/resume is intentionally not implemented yet, so a dropped connection currently removes that player from the room. Add reconnect credentials, a disconnect grace period, and state restoration before relying on long-running production races.
