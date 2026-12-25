import http from 'node:http';
import { config } from './config.js';
import { createDatabase, createStore } from './db.js';
import { createPubSub } from './pubsub.js';
import { createAiService } from './ai.js';
import { createMatchService } from './matchService.js';
import { createWsHub } from './wsHub.js';
import { createApp } from './app.js';

export async function startServer(overrides = {}) {
  const port = overrides.port ?? config.port;
  const dbPath = overrides.dbPath ?? config.dbPath;
  const enableSimulator = overrides.simulatorEnabled ?? config.simulatorEnabled;

  const db = createDatabase(dbPath);
  const store = createStore(db);
  const pubsub = createPubSub({
    redisUrl: overrides.redisUrl ?? config.redisUrl,
    instanceId: overrides.instanceId ?? config.instanceId,
  });
  await pubsub.init();

  const ai = createAiService();
  const matchService = createMatchService({ store, pubsub, ai });

  let wsHub;
  const { app } = createApp({
    store,
    matchService,
    ai,
    pubsub,
    getWsStats: () => (wsHub ? wsHub.getStats() : { totalClients: 0 }),
  });

  const server = http.createServer(app);
  wsHub = createWsHub({ server, pubsub, matchService });

  await new Promise((resolve) => {
    server.listen(port, resolve);
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;

  if (enableSimulator) {
    matchService.startSimulator();
  }

  console.log(`[krikbuzz-live] Server listening on http://localhost:${actualPort} (ws: /ws)`);

  return {
    port: actualPort,
    server,
    db,
    store,
    pubsub,
    ai,
    matchService,
    wsHub,
    async stop() {
      matchService.stopSimulator();
      await wsHub.close();
      await pubsub.close();
      await new Promise((resolve) => server.close(resolve));
      db.close();
    },
  };
}

// Run when executed directly as entrypoint
const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isMain) {
  const runtime = await startServer();
  const shutdown = async () => {
    console.log('\n[krikbuzz-live] Shutting down...');
    await runtime.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
