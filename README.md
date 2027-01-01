# Dual-Link Comms

A browser-based, two-way Bluetooth walkie-talkie and session recorder running 100% locally on a single laptop using Web Audio (`AudioContext.setSinkId()`) and `MediaRecorder`.

## Features

- **Dual-Earbuds Cross-Routing**: Routes User 1 Mic → User 2 Earbuds and User 2 Mic → User 1 Earbuds.
- **Push-To-Talk (PTT)**: Hold the on-screen pads or use keyboard shortcuts (`A` for User 1, `L` for User 2).
- **Recording Studio & Vault**:
  - Mixes both users' post-PTT transmissions into a single local audio recording.
  - Supports **Start**, **Pause / Resume**, **Stop & Save**, and **Auto-record on connect**.
  - Tracks per-speaker transmission segments (`U1` / `U2`) on the playback scrub bar.
  - Inline playback, clip renaming, and one-click `.webm` / `.ogg` download.

## Requirements

- **Google Chrome** or **Microsoft Edge** (requires `AudioContext.setSinkId()`).
- Two paired Bluetooth earbuds/headsets (or separate audio input/output devices).

## Development

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
```

## Docker

Build and run the production container:

```bash
docker build -t dual-link-comms .
docker run -d -p 8080:80 --name dual-link-comms dual-link-comms
```

Or use Docker Compose:

```bash
docker compose up --build -d
```

Then open `http://localhost:8080` in Google Chrome or Microsoft Edge (`localhost` is treated as a secure context for microphone and `setSinkId()` access).
