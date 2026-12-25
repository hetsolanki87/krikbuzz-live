import { config } from '../server/config.js';
import { createServerRuntime } from '../server/index.js';

const runtime = createServerRuntime({
  dbPath: process.env.DB_PATH || '/tmp/krikbuzz.sqlite',
});

// Initialize optional Redis Pub/Sub and start the live ball simulator on this Fluid Compute instance
runtime.pubsub.init().catch((err) => {
  console.warn('[vercel] PubSub init warning:', err.message);
});

if (config.simulatorEnabled) {
  runtime.matchService.startSimulator();
}

export default runtime.server;
