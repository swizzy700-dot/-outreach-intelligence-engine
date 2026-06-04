export const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

export const API_BASE_URL = API_BASE.replace(/\/$/, "");

export const CAMPAIGN_API_BASE = `${API_BASE_URL}/api/campaign`;
export const EVENTS_STREAM_URL = `${API_BASE_URL}/events/stream`;
export const METRICS_API_BASE = `${API_BASE_URL}/api/metrics`;
