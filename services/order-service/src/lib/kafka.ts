import { createKafkaClient, type Kafka, type Producer } from "@nexus/kafka";
import config from "../config/index.js";
import logger from "../utils/logger.js";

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
    "Kafka credentials not configured — event publishing is disabled (outbox rows are retained).",
  );
}

export { kafka, producer };
