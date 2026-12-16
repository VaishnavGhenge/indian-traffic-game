# Online racing

The browser uses the Vite LAN server by default. Set VITE_RACE_ORIGIN at build time to use a separate race server for both game modes. Use the HTTPS origin only, without a path.

## Local verification

Run these commands from the repository root with Chrome installed.

```sh
npm ci
npm run build:race
node tests/online.mjs
node tests/season2d.mjs
RACE_PATH=/3d.html node tests/online.mjs
```

The tests start separate web and race servers on loopback ports 5287 and 5288. Two browser contexts join by invite and verify movement and traffic in both directions.

## Hosting

1. Run `npm run build:race` and build the container from `server/cloud`. The generated race.cjs includes the server dependencies.
2. Set GAME_ORIGIN to the public game origin (for example https://indian-traffic-game.vercel.app). The server listens on PORT or 8080, serves /health and accepts room requests and WebSocket upgrades from that origin.
3. Use one instance. Rooms and tokens live in memory. Restarts and deployments clear active rooms. Allow enough concurrent requests for room actions alongside the open sockets. For Cloud Run, set the request timeout to 3600 seconds. The client reconnects after a dropped connection.
4. Run `VITE_RACE_ORIGIN=https://YOUR-SERVICE.run.app npm run build` with the actual service URL. Publish dist to the configured game origin.
5. Set GAME_URL to the public game origin when running either browser test to check the deployment. This creates a temporary room and starts a race.

The server supports up to 24 rooms of up to eight drivers each, and 110 open connections. Invite links contain the room code. Anyone with the code may join an open room. Drivers share traffic. In 2.5D, private hosts can turn player contact off. Mixed-mode races use ghosts. Keep the race server and client builds in sync when changing the protocol.


## Public races and times

In 2.5D, Quick match joins the fullest open public lobby with the same route, weather and traffic level, or creates one. Guests ready up and the host starts. Public settings stay fixed, including contact. Private rooms are excluded from listings and rankings.

Each event keeps the fastest 20 public finishes on this server, including the submitted display name, stock ride and elapsed milliseconds. The server measures elapsed time and checks progress, speed and reporting gaps. Client positions and driver names are self-reported, so use these boards for casual competition.

Set `RACE_DATA_DIR` to a writable persistent directory for the single race server. It defaults to `~/.traffic-rush`. The server replaces `rankings.json` on each qualifying result. An ephemeral container loses the file on replacement. Mount durable storage before relying on rankings across deployments. On a storage error, new results stay in memory and the leaderboard shows a warning.

## Scaling

See [SCALING.md](./SCALING.md) for current Vercel and Cloud Run capacity limits and the staged scaling plan (up to 10K CCU, including binary frames, sharding, R2 asset hosting, and Rust+WASM trade-offs).
