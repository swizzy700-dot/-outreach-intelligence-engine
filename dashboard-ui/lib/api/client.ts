import { METRICS_API_BASE } from "./config";

const BASE_URL = "/api/campaign";

/**
 * Generic request helper
 */
export type CampaignActionResponse = {
  status: string;
  message?: string;
  retryable?: boolean;
  data?: unknown;
};

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const method = options?.method ?? "GET";
  const fullUrl = `${BASE_URL}${url}`;

  if (method !== "GET") {
    console.log(`[API] ${method} ${fullUrl}`);
  }

  const res = await fetch(fullUrl, {
    method,
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(options?.headers ?? {}),
    },
    credentials: "include",
    ...options,
  });

  if (!res.ok) {
    const errorBody = await res.text();
    throw new Error(`API Error: ${res.status} - ${errorBody}`);
  }

  return res.json();
}

/**
 * Types coming from backend
 */
export type CampaignConfig = {
  country: string;
  city?: string;
  industries: string[];
  keywords: string[];
  maxLeads: number;
};

export type CampaignStartPayload = {
  name: string;
  leads: Array<{
    url: string;
    email: string;
    companyName?: string;
    industry?: string;
    country?: string;
  }>;
  config?: CampaignConfig;
};

export type EngineApiState = "off" | "ready" | "paused";

export type CampaignStatus = {
  status: "ready" | "idle" | "running" | "stopped" | "completed" | "no_leads";
  running: boolean;
  engine?: {
    state: EngineApiState;
    paused?: boolean;
  };
  timestamp?: number;
  lastError?: string | null;
};

export type LogsResponse = {
  logs: string[];
};

export type EventEmitterState = {
  state: string;
  nextActionIn?: number;
  formatted?: string | null;
};

export type QueueState = {
  isRunning: boolean;
  totalJobs: number;
  pendingJobs: number;
  runningJobs: number;
  completedJobs: number;
  failedJobs: number;
};

/**
 * API FUNCTIONS USED BY YOUR UI
 */

export async function startCampaign(config: CampaignConfig) {
  const payload: CampaignStartPayload = {
    name: `${config.country} ${config.industries.join(", ")} Campaign`,
    leads: [],
    config,
  };

  return request<CampaignActionResponse>("/start", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function stopCampaign() {
  return request<CampaignActionResponse>("/stop", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function startEngine() {
  return request<CampaignActionResponse>("/engine/start", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function pauseEngine() {
  return request<CampaignActionResponse>("/engine/pause", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function resumeEngine() {
  return request<CampaignActionResponse>("/engine/resume", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function stopEngine() {
  return request<CampaignActionResponse>("/engine/stop", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function getStatus() {
  return request<CampaignStatus>("/status");
}

export async function getLogs(): Promise<LogsResponse> {
  return request("/logs");
}

export async function getEventEmitterState(): Promise<EventEmitterState> {
  return request("/event-emitter-state");
}

export async function getQueueState(): Promise<QueueState> {
  return request("/queue-state");
}

export type MetricsResponse = {
  emailsSent: number;
  failedEmails: number;
  decisionsMade: number;
};

export async function getMetrics(): Promise<MetricsResponse> {
  const res = await fetch(`${METRICS_API_BASE}/`, {
    headers: { "Content-Type": "application/json" },
  });
  if (!res.ok) {
    throw new Error(`Metrics API Error: ${res.status}`);
  }
  return res.json();
}

export async function pingCampaignApi(): Promise<boolean> {
  try {
    await getStatus();
    return true;
  } catch {
    return false;
  }
}
