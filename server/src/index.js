import { httpServer, io, redis, redisPublisher, redisSubscriber } from "./application.js";

const port = Number(process.env.PORT) || 3001;

httpServer.listen(port, "0.0.0.0", () => {
  console.log(`SkyRush server listening on port ${port}`);
});

async function shutdown() {
  await new Promise((resolve) => io.close(resolve));
  await Promise.all([redis, redisPublisher, redisSubscriber].filter(Boolean).map((client) => client.quit()));
}

process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());
