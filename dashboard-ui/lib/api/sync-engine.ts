import {
  getEventEmitterState,
  getLogs,
  getQueueState,
  getStatus,
  type CampaignStatus,
  type EventEmitterState,
  type QueueState,
} from "./client";
import { buildEngineSnapshot, type EngineSnapshot } from "./engine-state";

export type EngineSyncResult = {
  snapshot: EngineSnapshot;
  apiConnected: true;
};

/**
 * Same endpoints as queue metrics / live feeds use for REST proof of API.
 * Uses allSettled so one failing route does not mark the whole API disconnected.
 */
export async function syncEngineFromApi(): Promise<EngineSyncResult> {
  const [statusResult, logsResult, emitterResult, queueResult] =
    await Promise.allSettled([
      getStatus(),
      getLogs(),
      getEventEmitterState(),
      getQueueState(),
    ]);

  const status: CampaignStatus =
    statusResult.status === "fulfilled"
      ? statusResult.value
      : { status: "ready", running: false };

  const queue: QueueState | null =
    queueResult.status === "fulfilled" ? queueResult.value : null;

  const hasCoreApi =
    statusResult.status === "fulfilled" || queueResult.status === "fulfilled";

  if (!hasCoreApi) {
    const reason =
      statusResult.status === "rejected"
        ? statusResult.reason
        : queueResult.status === "rejected"
          ? queueResult.reason
          : new Error("Campaign API unreachable");
    throw reason;
  }

  const logs =
    logsResult.status === "fulfilled" ? logsResult.value.logs ?? [] : [];

  const eventEmitter: EventEmitterState | null =
    emitterResult.status === "fulfilled" ? emitterResult.value : null;

  const snapshot = buildEngineSnapshot({
    status,
    logs,
    eventEmitter,
    queue,
    apiConnected: true,
  });

  return { snapshot, apiConnected: true };
}
