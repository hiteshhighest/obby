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

The client uses `VITE_SERVER_URL` to find the Socket.IO server. The server uses `PORT` and `CLIENT_ORIGIN`. The example files work for local development; set the deployed origins in each service's environment instead of using the local values.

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

The server exposes `GET /health` for deployment health checks.

## Deploy

Deploy the client as a static Vite site and deploy `server` as a persistent Node.js service that supports WebSockets. Run `npm run build` in `client` and publish `client/dist`. Set the client's `VITE_SERVER_URL` to the public Socket.IO service URL at build time. On the server, set `PORT` and `CLIENT_ORIGIN` to the public client origin (multiple comma-separated origins are accepted). Terminate TLS at the hosting platform or reverse proxy and allow WebSocket upgrades. Run `npm start` in `server`; configure `/health` as the service health check.
