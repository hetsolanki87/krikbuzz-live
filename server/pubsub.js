import { EventEmitter } from 'node:events';
import Redis from 'ioredis';
import { config } from './config.js';

const CHANNEL_PREFIX = 'krikbuzz:match:';

/**
 * Pub/Sub event bus for match events (ball, commentary, chat, scorecard, innings_summary).
 * Runs locally via EventEmitter by default, and transparently fans out across multiple
 * instances via Redis Pub/Sub when REDIS_URL is configured (G1).
 */
export function createPubSub({ redisUrl = config.redisUrl, instanceId = config.instanceId } = {}) {
  const local = new EventEmitter();
  local.setMaxListeners(0);

  let pubClient = null;
  let subClient = null;
  let redisConnected = false;

  if (redisUrl) {
    pubClient = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 2 });
    subClient = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 2 });

    subClient.on('pmessage', (_pattern, channel, raw) => {
      try {
        const envelope = JSON.parse(raw);
        // Ignore events already emitted locally by this exact instance to prevent double delivery
        if (envelope.origin === instanceId) return;
        const matchId = channel.slice(CHANNEL_PREFIX.length);
        local.emit(`match:${matchId}`, envelope.event);
      } catch {
        // Ignore malformed pub/sub frames
      }
    });

    const onError = (err) => {
      console.warn('[pubsub] Redis warning:', err.message);
      redisConnected = false;
    };
    pubClient.on('error', onError);
    subClient.on('error', onError);
  }

  return {
    get mode() {
      return redisUrl && redisConnected ? 'redis' : 'local';
    },

    async init() {
      if (!redisUrl || !pubClient || !subClient) return;
      try {
        await Promise.all([pubClient.connect(), subClient.connect()]);
        await subClient.psubscribe(`${CHANNEL_PREFIX}*`);
        redisConnected = true;
        console.log(`[pubsub] Redis Pub/Sub connected (${instanceId})`);
      } catch (err) {
        console.warn(`[pubsub] Redis unavailable, falling back to local bus: ${err.message}`);
        redisConnected = false;
      }
    },

    publish(matchId, event) {
      // Deliver locally immediately for sub-millisecond local fan-out
      local.emit(`match:${matchId}`, event);

      // Replicate to peer instances via Redis when connected
      if (redisConnected && pubClient) {
        const payload = JSON.stringify({ origin: instanceId, event });
        pubClient.publish(`${CHANNEL_PREFIX}${matchId}`, payload).catch((err) => {
          console.warn('[pubsub] Redis publish failed:', err.message);
        });
      }
    },

    subscribe(matchId, listener) {
      const key = `match:${matchId}`;
      local.on(key, listener);
      return () => local.off(key, listener);
    },

    async close() {
      local.removeAllListeners();
      if (subClient) {
        try {
          await subClient.quit();
        } catch {
          subClient.disconnect();
        }
      }
      if (pubClient) {
        try {
          await pubClient.quit();
        } catch {
          pubClient.disconnect();
        }
      }
    },
  };
}
