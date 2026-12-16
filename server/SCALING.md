# Scaling & Capacity Reference

Measured baseline and scaling roadmap for **Traffic Rush India** (Vercel static frontend + single-instance Cloud Run race server).

---

## Current Deployment Capacity

### Solo Mode (Vercel Static CDN)
- **Concurrency:** Thousands to tens of thousands of simultaneous players (physics, rendering, audio, and career storage run 100% client-side).
- **Bandwidth ceiling (Vercel Hobby: 100 GB/mo; Pro: 1 TB/mo):**
  - **2.5D (`/`):** ~1.3 MB uncached initial load (~120 KB gz JS/CSS + 328 KB poster + ~716 KB audio) → **~75,000+ fresh loads/mo** on Hobby.
  - **3D (`/3d.html`):** up to ~49 MB uncached (`public/models` 42 MB + textures/env/draco ~7.2 MB) → **~2,000 fresh loads/mo** on Hobby (~20,000 on Pro).

### Multiplayer Mode (Cloud Run `indian-traffic-race`)
- **Current config:** `1 vCPU`, `512 MiB` RAM, `max-instances=1`, `min-instances=0`, `concurrency=160`, `timeout=3600s`, `asia-south1`.
- **Hard limits in code:**
  - `110` concurrent WebSockets (`server/lan.ts`: `wss.clients.size >= 110`).
  - `24` concurrent rooms (`server/lan.ts`: `rooms.size >= 24`), up to `8` players/room (`src/topdown/RaceGrid.ts`: `ROOM_CAPACITY = 8`).
  - Per-IP caps: `40 POST / 10s`, `4` rooms/IP online (`6` LAN), `16` total / `10` unauthenticated WS/IP.
- **Measured per-room cost (heavy 520-vehicle map, 50 Hz sim, 30 Hz delta ticks):**
  - Simulation step: `~0.42 ms` (`~0.8–1.0 ms` total with JSON serialization & broadcast per `20 ms` tick).
  - Outbound bandwidth: `~15 KB/s` per active racer (~`506 B/tick` avg).
- **Realistic smooth ceiling today:** **~50–80 concurrent racers** across **12–16 simultaneous heavy rooms** (hard max: **110 sockets** / **24 rooms**).

---

## Scaling Roadmap

### Stage 1: Up to ~300–500 Peak CCU (~10K DAU) · ~$20–$120/mo
1. **3D Asset Bandwidth:** Move `public/models` (42 MB) and large textures/audio to **Cloudflare R2** (zero egress fees) behind a custom CDN domain.
2. **Vertical Cloud Run Bump:** Increase Cloud Run to `2–4 vCPU`, `1–2 GiB` RAM, `concurrency=400–500`, and raise `wss.clients.size` / `rooms.size` caps → **~250–350 concurrent multiplayer racers** on one instance with zero architecture changes.

### Stage 2: ~500 to 2,000+ Peak CCU
1. **Stateless Matchmaker + Sharded Game Nodes:**
   - Remove `max-instances=1` by putting open-room discovery and rankings (`server/Rankings.ts`) in **Redis** / Postgres.
   - Have `POST /__lan` (`create`/`join`/`match`) return `{ token, wsUrl }` pointing each room to its assigned game node; clients connect directly to `wsUrl`.
   - Run 1 Node worker per CPU core (`cluster` / `worker_threads`) on each node.
2. **Binary WebSocket Frames:**
   - Replace JSON `tick` payloads (`~506 B`) with packed binary (`DataView` / typed arrays, `~140–170 B`).
   - Cuts outbound bandwidth ~3× (`15 KB/s` → `~5 KB/s` per player) and significantly lowers serialization/GC CPU.

### Stage 3: 10,000 Simultaneous Concurrent Users (~2,500 Active Rooms)

#### Backend Language & Infrastructure Comparison (Binary WS, 10K CCU)
| Backend Stack | Est. Per-Room Tick (50 Hz) | Compute for 10K CCU | Est. Cost (VPS + R2) | Shared Physics with Client? | Rewrite Effort |
| --- | --- | --- | --- | --- | --- |
| **TypeScript / Node.js** | `~0.5–0.8 ms` | 6–8 × 16-vCPU nodes | ~$600–$1,200/mo | Yes (direct TS import) | Low (1–2 weeks) |
| **Go** (`gobwas/ws`, 1 goroutine/room) | `~0.12–0.20 ms` | 2–3 × 16-vCPU nodes | ~$250–$450/mo | No (must duplicate ~3k LOC sim) | Medium (3–5 weeks) |
| **Rust** (`tokio` + flat SoA structs) | `~0.04–0.08 ms` | 1–2 × 16–32 core boxes | ~$150–$350/mo | **Yes, via WASM** | High (4–8 weeks) |
| **C++** (`uWebSockets`) | `~0.04–0.07 ms` | 1–2 × 16–32 core boxes | ~$150–$350/mo | Yes (Emscripten, heavier tooling) | High (5–8 weeks) |

#### Key Architectural Notes for 10K CCU
- **Why Rust + WASM fits this codebase best:** Today `server/lan.ts` directly imports `TopDownSim.ts`, `HighwayContact.ts`, `Courses.ts`, `RoadSections.ts`, and `TopDownTypes.ts`. Rewriting the shared simulation core in **Rust** compiles to both a **native server binary** (10×–15× higher room density, zero GC pauses, ~1–2 GB RAM for 10K sockets) and **client WebAssembly** (`.wasm`, already permitted by `'wasm-unsafe-eval'` in `vercel.json`), avoiding dual-codebase physics drift.
- **Egress cost trap:** At 10K CCU, even binary `~5 KB/s` per player is **~400 Mbps** (~130 GB/hr; ~1.2 Gbps in JSON). Avoid high-egress cloud pricing (GCP/AWS `$0.08–$0.12/GB`); host game nodes on included-bandwidth bare-metal/VPS providers (e.g., Hetzner, OVH) and static assets on R2.
- **Regional latency:** Deploy 2–3 regional shards (e.g., India, EU, US) behind the matchmaker once player distribution goes global.
- **When to rewrite:** Stay in TypeScript through Stages 1–2; port the simulation + race server to Rust only once multiplayer traffic actually crosses ~300–500+ CCU and server compute costs justify the rewrite effort.
