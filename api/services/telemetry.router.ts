export const DISCOVERY_STREAM = "DISCOVERY_STREAM" as const;
export const PIPELINE_STREAM = "PIPELINE_STREAM" as const;
export const SYSTEM_STREAM = "SYSTEM_STREAM" as const;

export type TelemetryStream =
  | typeof DISCOVERY_STREAM
  | typeof PIPELINE_STREAM
  | typeof SYSTEM_STREAM;

export type TelemetryEventCategory = "discovery" | "pipeline" | "system";

export type TelemetryMetrics = {
  live_search?: number;
  fallback?: number;
  memory?: number;
  discovery_source?: string;
  discovery_mode?: string;
  cycle_state?: string;
  mutation_type?: string;
  error_state?: boolean;
};

export type TelemetryEvent = {
  id: string;
  type: string;
  event_type: string;
  stream: TelemetryStream;
  event_category: TelemetryEventCategory;
  message?: string;
  payload?: unknown;
  data?: unknown;
  timestamp: number;
  sequence: number;
  metrics?: TelemetryMetrics;
  mirrored_event?: boolean;
  ui_suppressed?: boolean;
};

type TelemetryEmitInput = {
  stream: TelemetryStream;
  event_type: string;
  payload?: unknown;
  message?: string;
  timestamp?: number;
  mirrored_event?: boolean;
  ui_suppressed?: boolean;
};

const STREAM_TO_CATEGORY: Record<TelemetryStream, TelemetryEventCategory> = {
  [DISCOVERY_STREAM]: "discovery",
  [PIPELINE_STREAM]: "pipeline",
  [SYSTEM_STREAM]: "system",
};

const events: TelemetryEvent[] = [];
const MAX_EVENTS = 500;
let eventSequence = 0;
let broadcastEvent: ((event: TelemetryEvent) => void) | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

function numberValue(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function extractMessage(payload: unknown): string | undefined {
  if (isRecord(payload)) {
    return stringValue(payload.message);
  }
  return stringValue(payload);
}

function extractNumberFromText(text: string | undefined, key: string): number | undefined {
  if (!text) return undefined;
  const match = text.match(new RegExp(`\\b${key}=(\\d+)`, "i"));
  return match ? Number(match[1]) : undefined;
}

function extractValueFromText(text: string | undefined, key: string): string | undefined {
  if (!text) return undefined;
  const match = text.match(new RegExp(`\\b${key}=([^\\s]+)`, "i"));
  return match?.[1];
}

function deriveMetrics(input: {
  stream: TelemetryStream;
  event_type: string;
  payload?: unknown;
  message?: string;
}): TelemetryMetrics | undefined {
  const payload = isRecord(input.payload) ? input.payload : {};
  const message = input.message ?? extractMessage(input.payload);
  const metrics: TelemetryMetrics = {};

  const liveSearch =
    numberValue(payload.live_search) ??
    numberValue(payload.liveSearchResults) ??
    numberValue(payload.liveResults) ??
    extractNumberFromText(message, "live_search");

  const fallback =
    numberValue(payload.fallback) ??
    numberValue(payload.fallbackResults) ??
    extractNumberFromText(message, "fallback");

  const memory =
    numberValue(payload.memory) ??
    numberValue(payload.memoryResults) ??
    extractNumberFromText(message, "memory");

  const source =
    stringValue(payload.source) ??
    stringValue(payload.discovery_source) ??
    stringValue(payload.final_source) ??
    extractValueFromText(message, "discovery_source") ??
    extractValueFromText(message, "final_source");

  const mode =
    stringValue(payload.mode) ??
    stringValue(payload.discovery_mode) ??
    stringValue(payload.final_state) ??
    extractValueFromText(message, "final_state") ??
    extractValueFromText(message, "state_persistent");

  const cycleState =
    stringValue(payload.cycle_state) ??
    stringValue(payload.cycleState) ??
    extractValueFromText(message, "cycle_state");

  const mutationType =
    stringValue(payload.mutation_type) ??
    stringValue(payload.mutationType) ??
    extractValueFromText(message, "mutation_type");

  const errorState =
    payload.error_state === true ||
    /\b(error|failed|failure|blocked|rate limited|all_providers_failed|all_retries_exhausted)\b/i.test(
      message ?? input.event_type,
    );

  if (liveSearch !== undefined) metrics.live_search = liveSearch;
  if (fallback !== undefined) metrics.fallback = fallback;
  if (memory !== undefined) metrics.memory = memory;
  if (source) metrics.discovery_source = source;
  if (mode) metrics.discovery_mode = mode;
  if (cycleState) metrics.cycle_state = cycleState;
  if (mutationType) metrics.mutation_type = mutationType;
  if (errorState) metrics.error_state = true;

  return Object.keys(metrics).length > 0 ? metrics : undefined;
}

function shouldSuppressUi(input: {
  stream: TelemetryStream;
  event_type: string;
  message?: string;
  metrics?: TelemetryMetrics;
  ui_suppressed?: boolean;
}): boolean {
  if (input.ui_suppressed === true) return true;

  const eventType = input.event_type.toUpperCase();
  const message = input.message ?? "";

  if (input.stream === SYSTEM_STREAM && eventType === "DISCOVERY_LIVE_SUCCESS") {
    return true;
  }

  if (/\b(cycle heartbeat|heartbeat)\b/i.test(message)) {
    return true;
  }

  if (/\b(retry|attempt \d+\/\d+|waiting \d+ms before retry)\b/i.test(message)) {
    return input.metrics?.error_state !== true;
  }

  return false;
}

const DISCOVERY_EVENT_TYPES = new Set([
  "DISCOVERY_SEARCH",
  "DISCOVERY_COMPLETE",
  "DISCOVERY_LIVE_SUCCESS",
  "DISCOVERY_LIVE_EMPTY",
  "DISCOVERY_MODE_UPDATE",
  "DISCOVERY_SOURCE_UPDATE",
  "SERP_RESULTS",
  "LIVE_SERP",
  "LIVE_SEARCH",
]);

const PIPELINE_EVENT_TYPES = new Set([
  "LEAD_DISCOVERED",
  "CONTACT_VALIDATION",
  "CONTACT_REJECTED",
  "CONTACT_EMAIL_FOUND",
  "ANALYSIS_STARTED",
  "ANALYSIS_COMPLETED",
  "INTELLIGENCE_SUMMARY",
  "DECISION_MADE",
  "OUTREACH_REJECTED",
  "OUTREACH_INITIATED",
  "OUTREACH_GENERATED",
  "EMAIL_SENT",
  "EMAIL_SENT_SUCCESS",
  "EMAIL_DISPATCHED",
  "EMAIL_FAILED",
  "EMAIL_QUEUED",
  "BATCH_CREATED",
  "LEAD_ACCEPTED",
  "LEAD_REJECTED",
  "PIPELINE_PROGRESS",
  "GEO_CHECK",
]);

export function routeEventTypeToStream(eventType: string): TelemetryStream {
  const normalized = eventType.toUpperCase();
  if (DISCOVERY_EVENT_TYPES.has(normalized)) return DISCOVERY_STREAM;
  if (PIPELINE_EVENT_TYPES.has(normalized)) return PIPELINE_STREAM;
  return SYSTEM_STREAM;
}

export function routeLegacyLogToStream(eventType: string, message: string): TelemetryStream {
  const normalizedEventType = eventType.toUpperCase();
  const line = message.toUpperCase();

  if (
    normalizedEventType.startsWith("DISCOVERY_") ||
    /\b(LIVE_SERP|LIVE_SEARCH|FALLBACK_CACHE|DISCOVERY_SOURCE|DISCOVERY SUMMARY|SOURCE ATTRIBUTION|SERP|OPEN WEB|SEARCH|CYCLE COMPLETE|MUTATION_TYPE|CYCLE_STATE)\b/.test(
      line,
    )
  ) {
    return DISCOVERY_STREAM;
  }

  if (
    normalizedEventType.startsWith("PIPELINE_") ||
    /\b(LEAD_DISCOVERED|LEAD_ACCEPTED|LEAD_REJECTED|LEAD_GATE_REJECTED|CONTACT_|CONTACT CONFIRMED|EMAIL_FOUND|EMAIL FAILED|EMAIL_FAILED|EMAIL SCAN|EMAIL FILTER|SCORING|FILTER|STAGE B|PREMIUM_STAGED|FALLBACK_STAGED|OUTREACH|ANALYSIS)\b/.test(
      line,
    )
  ) {
    return PIPELINE_STREAM;
  }

  return SYSTEM_STREAM;
}

export const TelemetryRouter = {
  isAvailable: true,

  setBroadcastFunction(fn: (event: TelemetryEvent) => void) {
    broadcastEvent = fn;
  },

  emit(input: TelemetryEmitInput): TelemetryEvent {
    const timestamp = input.timestamp ?? Date.now();
    const message = input.message ?? extractMessage(input.payload);
    const metrics = deriveMetrics({ ...input, message });
    const event: TelemetryEvent = {
      id: `tel_${++eventSequence}_${timestamp}`,
      type: input.event_type,
      event_type: input.event_type,
      stream: input.stream,
      event_category: STREAM_TO_CATEGORY[input.stream],
      message,
      payload: input.payload,
      data: input.payload,
      timestamp,
      sequence: eventSequence,
      metrics,
      mirrored_event: input.mirrored_event === true,
      ui_suppressed: shouldSuppressUi({
        stream: input.stream,
        event_type: input.event_type,
        message,
        metrics,
        ui_suppressed: input.ui_suppressed,
      }),
    };

    events.push(event);
    if (events.length > MAX_EVENTS) {
      events.shift();
    }

    if (broadcastEvent) {
      try {
        broadcastEvent(event);
      } catch (err) {
        console.error("[TELEMETRY ROUTER] Failed to broadcast event:", err);
      }
    }

    return event;
  },

  emitLegacyLog(input: {
    event_type: string;
    message: string;
    payload?: unknown;
    timestamp?: number;
  }): TelemetryEvent {
    const stream = routeLegacyLogToStream(input.event_type, input.message);
    return this.emit({
      stream,
      event_type: input.event_type,
      message: input.message,
      payload: input.payload,
      timestamp: input.timestamp,
    });
  },

  getEvents(): TelemetryEvent[] {
    return events;
  },

  getEventsByStream(stream: TelemetryStream): TelemetryEvent[] {
    return events.filter((event) => event.stream === stream);
  },
};
