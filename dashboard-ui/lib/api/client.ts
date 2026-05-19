const BASE_URL = "http://localhost:4000/api/campaign";

/**
 * Generic request helper
 */
async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE_URL}${url}`, {
    headers: {
      "Content-Type": "application/json",
    },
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

export type CampaignStatus = {
  status: "ready" | "idle" | "running" | "stopped" | "completed" | "no_leads";
  running: boolean;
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
    leads: [], // Empty leads array - backend will discover real leads
    config,
  };

  return request<{ status: string }>("/start", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function stopCampaign() {
  return request<{ status: string }>("/stop", {
    method: "POST",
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