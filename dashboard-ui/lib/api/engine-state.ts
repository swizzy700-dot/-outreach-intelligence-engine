import type {
  CampaignStatus,
  EngineApiState,
  EventEmitterState,
  QueueState,
} from "./client";

export type SystemLifecycle = "ONLINE" | "OFFLINE" | "PAUSED" | "CONNECTING";

/** Master gate: subsystems may only run when main engine is not OFFLINE */
export function isEngineSubsystemActive(lifecycle: SystemLifecycle): boolean {
  return lifecycle !== "OFFLINE";
}

export type EngineSnapshot = {
  lifecycle: SystemLifecycle;
  engineState: EngineApiState;
  enginePaused: boolean;
  campaignRunning: boolean;
  campaignStatus: CampaignStatus["status"];
  running: boolean;
  eventState: string | null;
  queue: QueueState | null;
  logs: string[];
  emailsSent: number;
  emailsFailed: number;
  leadFlowCount: number;
  lastProcessed: string | null;
  followUpCount: number;
  followUpByStep: Record<string, number>;
  lastFollowUpAt: number | null;
};

function resolveEngineState(status: CampaignStatus, eventState: string | null): {
  engineState: EngineApiState;
  enginePaused: boolean;
} {
  const fromApi = status.engine?.state;
  const normalizedEvent = eventState?.toUpperCase() ?? "";

  if (fromApi === "off" || fromApi === "ready" || fromApi === "paused") {
    return {
      engineState: fromApi,
      enginePaused: status.engine?.paused ?? fromApi === "paused",
    };
  }

  if (normalizedEvent.includes("PAUSED")) {
    return { engineState: "paused", enginePaused: true };
  }

  if (normalizedEvent.includes("READY") || normalizedEvent.includes("RUNNING")) {
    return { engineState: "ready", enginePaused: false };
  }

  if (status.status === "running" || status.running) {
    return { engineState: "ready", enginePaused: false };
  }

  if (status.status === "ready") {
    return { engineState: "ready", enginePaused: false };
  }

  if (status.status === "stopped" || status.status === "completed" || status.status === "no_leads") {
    return { engineState: "off", enginePaused: false };
  }

  return { engineState: "off", enginePaused: false };
}

/** Engine lifecycle from backend engine state only (not UI loading). */
export function deriveEngineLifecycle(
  engineState: EngineApiState,
  apiConnected: boolean,
): SystemLifecycle {
  if (!apiConnected) {
    return "OFFLINE";
  }
  if (engineState === "off") {
    return "OFFLINE";
  }
  if (engineState === "paused") {
    return "PAUSED";
  }
  return "ONLINE";
}

export function buildEngineSnapshot(input: {
  status: CampaignStatus;
  logs: string[];
  eventEmitter: EventEmitterState | null;
  queue: QueueState | null;
  apiConnected: boolean;
}): EngineSnapshot {
  const logs = input.logs ?? [];
  const eventState = input.eventEmitter?.state ?? null;
  const { engineState, enginePaused } = resolveEngineState(input.status, eventState);
  const campaignRunning =
    input.status.running === true && input.status.status === "running";

  const emailsSent = countLogMatches(logs, [
    /EMAIL_SENT_SUCCESS/i,
    /\[QUEUE\] Worker complete job/i,
    /email_sent_success/i,
  ]);

  const emailsFailed = countLogMatches(logs, [
    /EMAIL_FAILED/i,
    /email_sent_failed/i,
    /\[QUEUE\] Worker failed job/i,
  ]);

  let lastProcessed: string | null = null;
  for (let index = logs.length - 1; index >= 0; index -= 1) {
    const line = logs[index];
    if (
      /VERIFIED_EMAIL|EMAIL_SENT|PREMIUM_STAGED|Lead queue insert|EMAIL_QUEUED|BATCH_CREATED|LEAD_ACCEPTED|LEAD_REJECTED/i.test(line)
    ) {
      const match = line.match(/https?:\/\/[^\s]+/);
      if (match) {
        lastProcessed = match[0];
        break;
      }
    }
  }

  const followUpByStep: Record<string, number> = {};
  let followUpCount = 0;

  for (const line of logs) {
    if (!/follow[- ]?up|FOLLOW_UP/i.test(line)) {
      continue;
    }
    followUpCount += 1;
    const stepMatch = line.match(/step[:\s]+(\d+)/i);
    const stepKey = stepMatch ? `step_${stepMatch[1]}` : "unknown";
    followUpByStep[stepKey] = (followUpByStep[stepKey] ?? 0) + 1;
  }

  const queue = input.queue;
  const leadFlowCount =
    queue?.totalJobs ??
    countLogMatches(logs, [/DISCOVERY →/i, /Lead queue insert/i, /EMAIL_QUEUED/i, /BATCH_CREATED/i, /LEAD_ACCEPTED/i, /LEAD_REJECTED/i]);

  // Worker status fallback: if campaign is active but emitter is still idle/ready, infer active stage from logs.
  const normalizedEvent = eventState?.toUpperCase() ?? "";
  const inferredEventState =
    campaignRunning && (!eventState || normalizedEvent === "IDLE" || normalizedEvent === "READY")
      ? logs.some((line) => /DISCOVER/i.test(line))
        ? "DISCOVERING"
        : "RUNNING"
      : eventState;

  const lifecycle =
    engineState === "off"
      ? "OFFLINE"
      : deriveEngineLifecycle(engineState, input.apiConnected);

  return {
    lifecycle,
    engineState,
    enginePaused,
    campaignRunning,
    campaignStatus: input.status.status,
    running: input.status.running,
    eventState: inferredEventState,
    queue,
    logs,
    emailsSent: queue ? queue.completedJobs : emailsSent,
    emailsFailed: queue ? queue.failedJobs : emailsFailed,
    leadFlowCount,
    lastProcessed,
    followUpCount,
    followUpByStep,
    lastFollowUpAt: null,
  };
}

function countLogMatches(logs: string[], patterns: RegExp[]): number {
  return logs.reduce((count, line) => {
    return patterns.some((pattern) => pattern.test(line)) ? count + 1 : count;
  }, 0);
}
