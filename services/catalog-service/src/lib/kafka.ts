import { createKafkaClient, type Producer, type Kafka } from "@nexus/kafka";
import logger from "../utils/logger.js";
import config from "../config/index.js";

const { broker, username, password } = config.kafka;

let kafka: Kafka | null = null;
let producer: Producer | null = null;

if (broker && username && password) {
  const client = createKafkaClient({
    serviceName: config.serviceName,
    node_env: config.node_env,
    broker,
    username,
    password,
    sslRejectUnauthorized: false,
  });
  kafka = client.kafka;
  producer = client.producer;
} else {
  logger.warn(
    "Kafka credentials not configured — event publishing/consuming disabled; outbox rows accumulate.",
  );
}

// NOTE: no disconnect helper here. events/eventBus.ts owns the producer, so
// eventBus.disconnect() in server.ts is the single shutdown path (identity pattern).

export { kafka, producer };
