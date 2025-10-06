# Shipyard

A DVM (Data Vending Machine) service for scheduling and publishing Nostr events. Compatible with pablof7z's now-defunct shipyard.pub.

## Setup

1. Install dependencies:
   ```bash
   pnpm install
   ```

2. Create a `.env` file with the following variables:
   ```
   DVM_SECRET=<your-nostr-private-key-hex>
   DVM_NAME=<service-name>
   DVM_ABOUT=<service-description>
   DVM_PICTURE=<service-profile-picture-url>
   DVM_RELAYS=<comma-separated-relay-urls>
   INDEXER_RELAYS=<comma-separated-indexer-relay-urls>
   ```

## Usage

### Development
```bash
pnpm dev
```

### Production
```bash
pnpm build
pnpm start
```

## Features

- Listens for DVM requests to schedule Nostr event publishing
- Saves scheduled events to disk for persistence
- Automatically schedules saved events on startup
- Publishes events at specified times
- Sends status updates back to requesters
