import { evaluateRules } from "./rules.engine";
import { makeDecision } from "./decision.engine";
import { generateMessage } from "./message.engine";
import { analyzeWebsite } from "./website.intelligence.engine";
import { checkContactInfo } from "./contact.intelligence.engine";
import { generateReport } from "./report.generator";
import { queueEngine } from "./queue.engine";
import { sendEmail } from "./email.sender";
import { followUpEngine } from "./followup.engine";
import { logger } from "./logger.service";
import { TelemetryRouter } from "./telemetry.router";

import { OpenWebLeadProvider } from "../../core/real-discovery.service";
import { queuePersistence } from "./queue.persistence";

import { LeadStorageService } from "../services/lead-storage.service";
const leadStorage = new LeadStorageService(queuePersistence);

import {
  validateBusinessEmailForWebsite,
  validateBusinessWebsiteForLead,
  validateLeadValidationGate,
} from "../../core/lead-validation";
import {
  FALLBACK_PROMOTION_THRESHOLD,
  PREMIUM_BATCH_MAX,
  PREMIUM_BATCH_MIN,
  PREMIUM_SCORE_THRESHOLD,
  scoreLeadQuality,
} from "../../core/lead-quality";

type ActiveSendClass = "premium_batch" | "promoted_fallback_batch";

type PremiumBatchItem = {
  website: string;
  email: string;
  subject: string;
  body: string;
  companyName: string;
  quality_score: number;
};

function normalizeFinalGateText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const INDUSTRY_GATE_SIGNALS: Record<string, readonly string[]> = {
  plumbing: [
    "plumbing",
    "plumber",
    "sewer",
    "drain",
    "pipe",
    "backflow",
    "water heater",
    "leak",
    "fixture",
    "faucet",
    "toilet",
    "bathroom",
    "kitchen plumb",
    "rooter",
    "septic",
    "valve",
    "pump",
    "boiler",
    "water line",
    "hydro",
    "flow",
    "water main",
    "clog",
    "hydrojetting",
    "repiping",
    "waterproof",
    "flood",
  ],
  roofing: [
    "roofing",
    "roof",
    "shingle",
    "gutter",
    "siding",
    "flashing",
    "soffit",
    "fascia",
    "storm damage",
    "leak repair",
    "flat roof",
    "metal roof",
    "tile roof",
    "skylight",
    "attic",
    "ventilation",
    "exterior",
    "weatherproof",
    "storm",
    "hail",
    "wind damage",
  ],
  "real estate": [
    "real estate",
    "realtor",
    "property",
    "homes for sale",
    "broker",
    "listing",
    "mortgage",
    "home buying",
    "home selling",
    "mls",
    "agent",
    "buyer",
    "seller",
    "investment property",
    "commercial property",
    "residential",
    "rental",
    "lease",
    "apartment",
    "condo",
    "townhouse",
    "foreclosure",
    "escrow",
  ],
  "general contractor": [
    "contractor",
    "renovation",
    "remodel",
    "construction",
    "addition",
    "deck",
    "basement",
    "permit",
    "build",
    "carpentry",
    "drywall",
    "framing",
    "flooring",
    "tile",
    "painting",
    "masonry",
    "concrete",
    "foundation",
    "structural",
    "custom build",
  ],
  hvac: [
    "hvac",
    "heating",
    "cooling",
    "air conditioning",
    "furnace",
    "boiler",
    "heat pump",
    "ductwork",
    "ventilation",
    "thermostat",
    "air quality",
    "refrigerant",
    "mini split",
    "ac repair",
    "climate control",
    "indoor air",
    "compressor",
    "condenser",
  ],
  electrician: [
    "electrician",
    "electrical",
    "wiring",
    "circuit",
    "panel",
    "outlet",
    "voltage",
    "generator",
    "lighting",
    "breaker",
    "conduit",
    "grounding",
    "ev charger",
    "solar",
    "smart home",
    "low voltage",
    "high voltage",
    "residential electric",
    "commercial electric",
  ],
};

function findIndustryGateSignal(gateText: string, industry: string): string | null {
  const normalizedIndustryKey = normalizeFinalGateText(industry);
  if (!normalizedIndustryKey) return null;

  const mapKey = Object.keys(INDUSTRY_GATE_SIGNALS).find(
    (key) =>
      normalizedIndustryKey.includes(key) || key.includes(normalizedIndustryKey),
  );

  const terms = mapKey
    ? [...INDUSTRY_GATE_SIGNALS[mapKey], normalizedIndustryKey]
    : [normalizedIndustryKey];

  for (const term of terms) {
    const normalizedTerm = normalizeFinalGateText(term);
    if (normalizedTerm && gateText.includes(normalizedTerm)) {
      return term;
    }
  }

  return null;
}

/**
 * SOFT SIGNAL DETECTION (safe + non-blocking logic)
 */
function detectSoftSignals(text: string) {
  const t = normalizeFinalGateText(text);

  return {
    isMediaLike: /\b(news|media|press|broadcast|journal|tv)\b/.test(t),
    isGeoNoise: /\b(nigeria|ghana|kenya|india|pakistan|philippines)\b/.test(t),
  };
}

/**
 * FINAL GATE SCORING ENGINE (CLEAN + SAFE + NO HARD BLOCK LEAKS)
 */
function computeFinalGateScore(input: {
  text: string;
  country: string;
  industry?: string;
}) {
  const text = normalizeFinalGateText(input.text);
  const country = normalizeFinalGateText(input.country);
  const industry = input.industry ? normalizeFinalGateText(input.industry) : "";

  const signals = detectSoftSignals(text);

  let score = 50;

  // 🇺🇸 GEO PRIORITY BOOST (stable + strict)
  if (country === "united states") {
    score += 30;
  }

  // secondary US signal reinforcement
  if (text.includes("united states") || text.includes("usa")) {
    score += 15;
  }

  // 🧠 INDUSTRY FLEX MATCH (safe containment, no explosion lists)
  if (industry.length > 2 && text.includes(industry)) {
    score += 20;
  }

  // 🚫 MEDIA PENALTY (soft filter only)
  if (signals.isMediaLike) {
    score -= 20;
  }

  // 🌍 GEO NOISE PENALTY (soft only, never hard block)
  if (signals.isGeoNoise) {
    score -= 10;
  }

  return {
    score,
    isValid: score >= 35,
  };
}

class EventEmitter {
  private listeners: Map<string, Function[]> = new Map();
  private currentState: string = 'IDLE';
  private nextActionTime?: number;
  private countdownInterval?: NodeJS.Timeout;
  
  on(event: string, callback: Function) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, []);
    }
    this.listeners.get(event)!.push(callback);
  }
  
  emit(event: string, data?: any) {
    const callbacks = this.listeners.get(event);
    if (callbacks) {
      callbacks.forEach(callback => callback(data));
    }
  }
  
  // State management for dashboard observability
  setCurrentState(state: string) {
    this.currentState = state;
    this.nextActionTime = undefined;

    if (this.countdownInterval) {
      clearInterval(this.countdownInterval);
      this.countdownInterval = undefined;
    }

    this.emit('state_changed', {
      state: this.currentState,
      nextActionIn: null,
      formatted: this.currentState,
    });
  }
  
  private formatTime(ms: number): string {
    if (ms <= 0) return 'Ready';
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    
    if (hours > 0) {
      return `${hours}h ${minutes % 60}m`;
    } else if (minutes > 0) {
      return `${minutes}m ${seconds % 60}s`;
    } else {
      return `${seconds}s`;
    }
  }
  
  getCurrentState() {
    return {
      state: this.currentState,
      nextActionIn: this.nextActionTime,
      formatted: this.nextActionTime ? this.formatTime(this.nextActionTime - Date.now()) : null
    };
  }
}

const eventEmitter = new EventEmitter();

function flushSendBatch(
  batch: PremiumBatchItem[],
  sendClass: ActiveSendClass,
  addLog: (message: string) => void,
): void {
  if (!isEngineActive()) return;
  if (!batch.length) return;

  addLog(`[BATCH] ▶ Queuing ${batch.length} lead(s) [${sendClass}]`);

  eventEmitter.emit("BATCH_CREATED", {
    sendClass,
    batchSize: batch.length,
  });

  batch.forEach((item, index) => {
    if (!isEngineActive()) return;

    const jobId = `${item.website}-${Date.now()}-${index}`;

    queueEngine.addJob({
      id: jobId,
      type: "SEND_EMAIL",
      payload: {
        to: item.email,
        subject: item.subject,
        body: item.body,
        quality_score: item.quality_score,
      },
      runAt: Date.now() + 5000 + index * 3000,
    });

   eventEmitter.emit("EMAIL_QUEUED", {
  website: item.website,
  email: item.email,
  quality_score: item.quality_score,
  batch: sendClass,
  jobId,
  status: "queued",
});



    try {
      markDomainInCooldown(new URL(item.website).hostname);
    } catch {}

    followUpEngine.onEmailSent(item.website, item.email);

    // ❌ REMOVED: wrong early success event
    // eventEmitter.emit("email_sent_success", { ... });
  });

  addLog(`[BATCH] ✅ ${batch.length} email(s) queued (${sendClass})`);
}

/** Production lock: exactly one send class per flush — never mixed. */
function executeCycleBatchLock(
  premiumBatch: PremiumBatchItem[],
  fallbackInput: PremiumBatchItem[],
  addLog: (message: string) => void,
): ActiveSendClass | "none" {
  if (premiumBatch.length >= PREMIUM_BATCH_MIN) {
    const batch = premiumBatch.splice(
      0,
      Math.min(premiumBatch.length, PREMIUM_BATCH_MAX),
    );
    flushSendBatch(batch, "premium_batch", addLog);
    return "premium_batch";
  }

  const eligibleFallback = fallbackInput
    .filter((item) => item.quality_score >= FALLBACK_PROMOTION_THRESHOLD)
    .sort((a, b) => b.quality_score - a.quality_score);

  if (eligibleFallback.length > 0) {
    const batch = eligibleFallback.slice(0, PREMIUM_BATCH_MAX);

    const sentWebsites = new Set(batch.map((item) => item.website));

    for (let index = fallbackInput.length - 1; index >= 0; index -= 1) {
      if (sentWebsites.has(fallbackInput[index].website)) {
        fallbackInput.splice(index, 1);
      }
    }

    flushSendBatch(batch, "promoted_fallback_batch", addLog);
    return "promoted_fallback_batch";
  }

  if (premiumBatch.length > 0) {
    const batch = premiumBatch.splice(0, premiumBatch.length);
    flushSendBatch(batch, "premium_batch", addLog);
    return "premium_batch";
  }

  addLog("[BATCH] LOCK — no sendable batch this cycle");
  return "none";
}

export function getEventEmitter() {
  return eventEmitter;
}

// Connect campaign events to event stream for dashboard
import { eventStream } from './event.stream';

eventEmitter.on('search_started', (data: any) => {
  eventStream.emit('DISCOVERY_SEARCH', `🔎 DiscoveryWorker → Searching ${data.industries?.join(', ')} in ${data.country}`, {
    worker: 'DiscoveryWorker',
    role: 'Discovery',
    task: 'search',
    industries: data.industries,
    country: data.country,
    timestamp: Date.now(),
  });
});


eventEmitter.on('discovery_completed', (data: any) => {
  eventStream.emit('DISCOVERY_COMPLETE', `🔎 DiscoveryWorker → Found ${data.leadsFound} candidate(s) in ${data.country}`, {
    worker: 'DiscoveryWorker',
    role: 'Discovery',
    task: 'completed',
    leadsFound: data.leadsFound,
    country: data.country,
    timestamp: Date.now(),
  });
});

eventEmitter.on('website_found', (data: any) => {
  eventStream.emit('LEAD_DISCOVERED', `✅ DiscoveryWorker → Candidate discovered: ${data.companyName || data.website}`, {
    worker: 'DiscoveryWorker',
    role: 'Discovery',
    task: 'discover',
    website: data.website,
    companyName: data.companyName,
    industry: data.industry,
    timestamp: Date.now(),
  });
});

eventEmitter.on('validating_contact', (data: any) => {
  eventStream.emit('CONTACT_VALIDATION', `📡 ContactWorker → Validating contact for ${data.website}`, {
    worker: 'ContactWorker',
    role: 'Contact',
    task: 'validate_contact',
    website: data.website,
    timestamp: Date.now(),
  });
});

eventEmitter.on('no_contact_found', (data: any) => {
  eventStream.emit('CONTACT_REJECTED', `❌ ContactWorker → No contact for ${data.website}: ${data.reason}`, {
    worker: 'ContactWorker',
    role: 'Contact',
    task: 'no_contact',
    website: data.website,
    reason: data.reason,
    timestamp: Date.now(),
  });
});

eventEmitter.on('email_detected', (data: any) => {
  eventStream.emit('CONTACT_EMAIL_FOUND', `📡 ContactWorker → Email found for ${data.website}: ${data.email}`, {
    worker: 'ContactWorker',
    role: 'Contact',
    task: 'email_found',
    website: data.website,
    email: data.email,
    timestamp: Date.now(),
  });
});

eventEmitter.on('lighthouse_started', (data: any) => {
  eventStream.emit('ANALYSIS_STARTED', `🧠 IntelligenceWorker → Analyzing ${data.website}`, {
    worker: 'IntelligenceWorker',
    role: 'Analysis',
    task: 'audit',
    website: data.website,
    timestamp: Date.now(),
  });
});

eventEmitter.on('lighthouse_completed', (data: any) => {
  eventStream.emit('ANALYSIS_COMPLETED', `🧠 IntelligenceWorker → Completed analysis for ${data.website}: P=${data.performance}, SEO=${data.seo}`, {
    worker: 'IntelligenceWorker',
    role: 'Analysis',
    task: 'audit_complete',
    website: data.website,
    performance: data.performance,
    seo: data.seo,
    timestamp: Date.now(),
  });
});

eventEmitter.on('intelligence_complete', (data: any) => {
  eventStream.emit('INTELLIGENCE_SUMMARY', `🧠 IntelligenceWorker → Scored ${data.website}: ${data.intelligenceScore}`, {
    worker: 'IntelligenceWorker',
    role: 'Analysis',
    task: 'score',
    website: data.website,
    intelligenceScore: data.intelligenceScore,
    timestamp: Date.now(),
  });
});

eventEmitter.on('ai_analysis_done', (data: any) => {
  eventStream.emit('DECISION_MADE', `🧠 DecisionWorker → ${data.website}: ${data.decision} (${data.reason})`, {
    worker: 'DecisionWorker',
    role: 'Decision',
    task: 'decide',
    website: data.website,
    decision: data.decision,
    reason: data.reason,
    timestamp: Date.now(),
  });
});

eventEmitter.on('outreach_rejected', (data: any) => {
  eventStream.emit('OUTREACH_REJECTED', `❌ FilterWorker → Rejected ${data.website}: ${data.reason}`, {
    worker: 'FilterWorker',
    role: 'Filter',
    task: 'reject',
    website: data.website,
    reason: data.reason,
    timestamp: Date.now(),
  });
});

eventEmitter.on('outreach_initiated', (data: any) => {
  eventStream.emit('OUTREACH_INITIATED', `📧 OutreachWorker → Starting outreach for ${data.website}`, {
    worker: 'OutreachWorker',
    role: 'Outreach',
    task: 'start',
    website: data.website,
    timestamp: Date.now(),
  });
});

eventEmitter.on('outreach_generated', (data: any) => {
  eventStream.emit('OUTREACH_GENERATED', `📧 OutreachWorker → Generated email for ${data.website}`, {
    worker: 'OutreachWorker',
    role: 'Outreach',
    task: 'generated',
    website: data.website,
    timestamp: Date.now(),
  });
});

eventEmitter.on('email_sent_success', (data: any) => {
  eventStream.emit('EMAIL_SENT', `🚀 DispatchWorker → Sent ${data.email} for ${data.website}`, {
    worker: 'DispatchWorker',
    role: 'Dispatch',
    task: 'sent',
    website: data.website,
    email: data.email,
    quality_score: data.quality_score,
    timestamp: Date.now(),
  });
});

eventEmitter.on('EMAIL_QUEUED', (data: any) => {
  eventStream.emit('EMAIL_QUEUED', `🚀 DispatchWorker → Queued email for ${data.website}`, {
    worker: 'DispatchWorker',
    role: 'Dispatch',
    task: 'queued',
    website: data.website,
    email: data.email,
    quality_score: data.quality_score,
    batch: data.batch,
    timestamp: Date.now(),
  });
});

eventEmitter.on('BATCH_CREATED', (data: any) => {
  eventStream.emit('BATCH_CREATED', `🚀 DispatchWorker → Batch created with ${data.batchSize} lead(s) [${data.sendClass}]`, {
    worker: 'DispatchWorker',
    role: 'Dispatch',
    task: 'batch_created',
    sendClass: data.sendClass,
    batchSize: data.batchSize,
    timestamp: Date.now(),
  });
});

eventEmitter.on('LEAD_ACCEPTED', (data: any) => {
  eventStream.emit('LEAD_ACCEPTED', `✅ FilterWorker → Accepted lead ${data.website} (${data.class})`, {
    worker: 'FilterWorker',
    role: 'Filter',
    task: 'accepted',
    website: data.website,
    email: data.email,
    quality_score: data.quality_score,
    leadClass: data.class,
    timestamp: Date.now(),
  });
});

eventEmitter.on('LEAD_REJECTED', (data: any) => {
  eventStream.emit('LEAD_REJECTED', `❌ FilterWorker → Rejected ${data.website}: ${data.reason}`, {
    worker: 'FilterWorker',
    role: 'Filter',
    task: 'rejected',
    website: data.website,
    reason: data.reason,
    details: data.details,
    timestamp: Date.now(),
  });
});

eventEmitter.on('SERP_RESULTS', (data: any) => {
  eventStream.emit('SERP_RESULTS', `🔎 DiscoveryWorker → ${data.count} candidate(s) returned for ${data.country}`, {
    worker: 'DiscoveryWorker',
    role: 'Discovery',
    task: 'serp_results',
    country: data.country,
    industries: data.industries,
    count: data.count,
    timestamp: Date.now(),
  });
});

eventEmitter.on('GEO_CHECK', (data: any) => {
  eventStream.emit('GEO_CHECK', `🌍 GeoWorker → ${data.website} geo=${data.detectedCountry} target=${data.targetCountry} match=${data.match}`, {
    worker: 'GeoWorker',
    role: 'Geo',
    task: 'geo_check',
    website: data.website,
    targetCountry: data.targetCountry,
    detectedCountry: data.detectedCountry,
    match: data.match,
    timestamp: Date.now(),
  });
});

eventEmitter.on('email_sent_failed', (data: any) => {
  eventStream.emit('EMAIL_FAILED', `❌ DispatchWorker → Email failed for ${data.website}: ${data.reason}`, {
    worker: 'DispatchWorker',
    role: 'Dispatch',
    task: 'failed',
    website: data.website,
    reason: data.reason,
    timestamp: Date.now(),
  });
});

eventEmitter.on('campaign_stopped', (data: any) => {
  eventStream.emit('CAMPAIGN_STOPPED', '🛑 ControlWorker → Campaign stopped by user', {
    worker: 'ControlWorker',
    role: 'Control',
    task: 'stopped',
    timestamp: Date.now(),
  });
});

eventEmitter.on('state_changed', (data: any) => {
  eventStream.emit('WORKER_STATUS', `⚙️ Worker state: ${data.state} ${data.formatted ? `· ${data.formatted}` : ''}`, {
    worker: 'SystemWorker',
    role: 'System',
    task: 'state_changed',
    state: data.state,
    nextActionIn: data.nextActionIn,
    formatted: data.formatted,
    timestamp: Date.now(),
  });
});

eventEmitter.on('worker_stage', (data: any) => {
  eventStream.emit('WORKER_STAGE', `➡️ Worker stage: ${data.stage}`, {
    worker: 'SystemWorker',
    role: 'System',
    task: 'worker_stage',
    stage: data.stage,
    details: data.details ?? null,
    timestamp: data.timestamp ?? Date.now(),
  });
});

eventEmitter.on('pipeline_progress', (data: any) => {
  eventStream.emit('PIPELINE_PROGRESS', `📈 Pipeline progress: ${data.leadsProcessed ?? 0} leads processed, ${data.rejectedCount ?? 0} rejected`, {
    worker: 'PipelineWorker',
    role: 'Pipeline',
    task: 'pipeline_progress',
    leadsProcessed: data.leadsProcessed,
    rejectedCount: data.rejectedCount,
    queuedCount: data.queuedCount,
    sendClass: data.sendClass,
    timestamp: data.timestamp ?? Date.now(),
  });
});

eventEmitter.on('pipeline_metrics', (data: any) => {
  eventStream.emit('PIPELINE_METRICS', `📊 Pipeline metrics: ${data.completedJobs ?? 0} complete, ${data.failedJobs ?? 0} failed`, {
    worker: 'PipelineWorker',
    role: 'Pipeline',
    task: 'pipeline_metrics',
    totalJobs: data.totalJobs,
    pendingJobs: data.pendingJobs,
    runningJobs: data.runningJobs,
    completedJobs: data.completedJobs,
    failedJobs: data.failedJobs,
    rejectedCount: data.rejectedCount,
    queuedCount: data.queuedCount,
    sendClass: data.sendClass,
    timestamp: data.timestamp ?? Date.now(),
  });
});

eventEmitter.on('countdown_update', (data: any) => {
  eventStream.emit('countdown_update', `Next action in ${data.formatted}`, {
    state: data.state,
    remaining: data.remaining,
    formatted: data.formatted,
    timestamp: Date.now()
  });
});

// Unified lead interface for compatibility
interface UnifiedLead {
  id: string;
  url: string;
  website: string;
  email?: string;
  companyName?: string;
  industry?: string;
  country?: string;
  location?: string;
}

let campaignProcess: any = null;
let logs: string[] = [];
let status: "ready" | "idle" | "running" | "stopped" | "completed" | "no_leads" = "ready";
let lastError: string | null = null;
type EngineState = "off" | "ready" | "paused";
let engineState: EngineState = "off";
let enginePaused = false;
// Single gate: engine must be ready and not paused for campaign/queue work
const isEngineActive = () => engineState === "ready" && !enginePaused;
const processedLeads = new Set<string>();
const PROCESSED_DOMAIN_COOLDOWN_MS = 30 * 60 * 1000;
const processedDomains = new Map<string, number>();

function isDomainInCooldown(hostname: string): boolean {
  const lastProcessedAt = processedDomains.get(hostname);
  if (!lastProcessedAt) return false;

  if (Date.now() - lastProcessedAt >= PROCESSED_DOMAIN_COOLDOWN_MS) {
    processedDomains.delete(hostname);
    return false;
  }

  return true;
}

function markDomainInCooldown(hostname: string): void {
  processedDomains.set(hostname, Date.now());
}
let campaignAbortController: AbortController | null = null;
let campaignLoopPromise: Promise<void> | null = null;
let queueWorkerStarted = false;

// Export status getter for controllers
export function getCampaignStatus() {
  return status;
}

export function setCampaignStatus(newStatus: "ready" | "idle" | "running" | "stopped" | "completed" | "no_leads") {
  status = newStatus;
}

export function getLastError() {
  return lastError;
}

const MAX_LOGS = 200;

type CampaignLogMessage =
  | string
  | {
      type: string;
      payload?: Record<string, unknown>;
    };

function eventTypeFromLegacyLog(logLine: string): string {
  const prefix = logLine.match(/^\[([^\]]+)\]/)?.[1];
  if (!prefix) return "LOG";
  return prefix
    .trim()
    .replace(/[^a-z0-9]+/gi, "_")
    .replace(/^_+|_+$/g, "")
    .toUpperCase() || "LOG";
}

export function addLog(message: CampaignLogMessage) {
  const logLine = typeof message === "string" ? message : JSON.stringify(message);

  logs.push(logLine);

  if (logs.length > MAX_LOGS) {
    logs.shift();
  }

  console.log(logLine);

  try {
    const eventType = typeof message === "string" ? eventTypeFromLegacyLog(logLine) : message.type;
    const payload = typeof message === "string" ? { message: logLine } : message.payload;
    TelemetryRouter.emitLegacyLog({
      event_type: eventType,
      message: logLine,
      payload,
    });
  } catch {
    // Backward compatibility: raw campaign logs remain the source of truth if telemetry is unavailable.
  }
}

addLog(`[CAMPAIGN] Engine offline — use dashboard Start Engine when ready`);

const sleep = (ms: number) =>
  new Promise((resolve, reject) => {
    const signal = campaignAbortController?.signal;
    if (signal?.aborted) return reject(new Error("aborted"));
    const t = setTimeout(() => {
      resolve(undefined);
    }, ms);

    if (signal) {
      signal.addEventListener(
        "abort",
        () => {
          clearTimeout(t);
          reject(new Error("aborted"));
        },
        { once: true },
      );
    }
  });

async function ensureQueueWorker(): Promise<void> {
  if (queueWorkerStarted) {
    return;
  }

  addLog(`[ENGINE] Initializing queue worker`);
  queueEngine.startWorker(async (job) => {
    if (!isEngineActive()) {
      return;
    }
    if (job.type !== "SEND_EMAIL") {
      logger.info(`[QUEUE] Skipping unsupported job type: ${job.type}`);
      return;
    }

    addLog(`[QUEUE] Processing job: ${job.id}`);
    const result = await sendEmail(job.payload);
    if (!result.success) {
      addLog(`[QUEUE] ❌ Email send failed: ${result.error}`);
      throw new Error(result.error);
    }

    addLog(`[QUEUE] ✅ Email sent for job ${job.id}: ${result.messageId}`);
    logger.info(`[QUEUE] Email sent for job ${job.id}: ${result.messageId}`);
  });
  queueWorkerStarted = true;
  addLog(`[ENGINE] Queue worker started`);
}

export const campaignService = {
  isRunning: false,

    leadStorage: new LeadStorageService(queuePersistence),

async processLeadPipeline(lead: UnifiedLead) {
  const storage = this.leadStorage;

  try {
   await storage.upsertLead({
  id: lead.id ?? crypto.randomUUID(),
  website: lead.website,
  email: lead.email ?? undefined,
  companyName: lead.companyName ?? undefined,
  industry: lead.industry ?? undefined,
  country: lead.country ?? undefined,
  status: "discovered",
  createdAt: new Date(),
  updatedAt: new Date(),
});

    // 2. VALIDATION
    const validation = await validateLeadValidationGate({
      websiteUrl: lead.website,
      name: lead.companyName,
      industry: lead.industry,
      requireContact: false,
      gateMode: "discovery",
    });

    if (!validation.valid) {
      await storage.updateStatus(lead.website, "failed");
      return;
    }

    await storage.updateStatus(lead.website, "validated");

    // 3. QUEUE EMAIL JOB (FIXED SHAPE)
    await queueEngine.addJob({
      id: crypto.randomUUID(),
      type: "SEND_EMAIL",
      runAt: Date.now(),
      payload: {
        website: lead.website,
        email: lead.email,
        companyName: lead.companyName,
      },
    });

    await storage.updateStatus(lead.website, "approved");
  } catch (err: any) {
    addLog(`[PIPELINE] Lead failed: ${err.message}`);
    await storage.updateStatus(lead.website, "failed");
  }
},

  async startEngine() {
    addLog(`[ENGINE] ▶ START_REQUEST`);

    if (isEngineActive()) {
      addLog(`[ENGINE] Already ready`);
      return {
        status: "SUCCESS",
        message: "Engine already ready",
        data: { engineState },
        retryable: false,
      };
    }

    if (status === "stopped" || engineState === "off") {
      try {
        await this.reinitialiseServices();
      } catch (error: any) {
        lastError = error?.message || "Engine initialization failed";
        addLog(`[ENGINE] ❌ Reinitialisation failed: ${lastError}`);
        return {
          status: "FAILED",
          message: lastError,
          data: { engineState },
          retryable: true,
        };
      }
    }

    try {
      await ensureQueueWorker();
    } catch (error: any) {
      lastError = error?.message || "Queue worker failed to start";
      addLog(`[ENGINE] ❌ Queue worker failed: ${lastError}`);
      return {
        status: "FAILED",
        message: lastError,
        data: { engineState },
        retryable: true,
      };
    }

    engineState = "ready";
    enginePaused = false;
    status = "ready";
    this.isRunning = false;
    lastError = null;
    eventEmitter.setCurrentState("READY");
    addLog(`[ENGINE] ✅ Engine ready — campaign not started`);

    return {
      status: "SUCCESS",
      message: "Engine initialized",
      data: { engineState },
      retryable: false,
    };
  },

  pauseEngine() {
    addLog(`[ENGINE] ⏸ PAUSE_REQUEST`);

    if (engineState !== "ready") {
      const message =
        engineState === "paused"
          ? "Engine is already paused"
          : "Engine is not ready";
      addLog(`[ENGINE] ❌ ${message}`);
      return { 
        status: "FAILED", 
        message, 
        data: { engineState },
        retryable: false 
      };
    }

    // Stop campaign if it's running before pausing engine
    if (this.isRunning) {
      addLog(`[ENGINE] Stopping campaign before pause`);
      this.stopCampaign();
    }

    try {
      queueEngine.stop();
    } catch {
      /* ignore */
    }

    enginePaused = true;
    engineState = "paused";
    eventEmitter.setCurrentState("PAUSED");
    addLog(`[ENGINE] ⏸ Engine paused`);

    return {
      status: "SUCCESS",
      message: "Engine paused",
      data: { engineState },
      retryable: false,
    };
  },

  resumeEngine() {
    addLog(`[ENGINE] ▶ RESUME_REQUEST`);

    if (engineState !== "paused") {
      const message = "Engine is not paused";
      addLog(`[ENGINE] ❌ ${message}`);
      return {
        status: "FAILED",
        message,
        data: { engineState },
        retryable: false,
      };
    }

    enginePaused = false;
    engineState = "ready";
    status = "ready";
    eventEmitter.setCurrentState("READY");
    addLog(`[ENGINE] ▶ Engine resumed — campaign not auto-started`);

    return {
      status: "SUCCESS",
      message: "Engine resumed",
      data: { engineState },
      retryable: false,
    };
  },

  stopEngine() {
    addLog(`[ENGINE] ■ STOP_REQUEST`);
    
    try {
      // Stop campaign if running
      if (this.isRunning) {
        this.stopCampaign();
      }

      try {
        queueEngine.stop();
      } catch {
        /* ignore */
      }
      
      // Shutdown engine
      this.shutdownEngine();
    } catch (err: any) {
      addLog(`[ENGINE] ⚠️ Error during shutdown: ${err.message}`);
    }
    
    addLog(`[ENGINE] ■ Engine shut down`);
    
    return {
      status: "SUCCESS",
      message: "Engine stopped",
      data: { engineState },
      retryable: false,
    };
  },

  shutdownEngine() {
    engineState = "off";
    enginePaused = false;
    status = "stopped";
    this.isRunning = false;
    lastError = null;

    if (campaignAbortController) {
      try {
        campaignAbortController.abort();
      } catch {
        /* ignore */
      }
      campaignAbortController = null;
    }
    campaignLoopPromise = null;

    try {
      if (eventEmitter["countdownInterval"]) {
        clearInterval(eventEmitter["countdownInterval"]);
        eventEmitter["countdownInterval"] = undefined;
      }
    } catch {
      /* ignore */
    }

    if (campaignProcess) {
      try {
        campaignProcess.kill?.("SIGTERM");
      } catch {
        /* ignore */
      }
      campaignProcess = null;
    }

    try {
      queueEngine.stop();
      queueEngine.clear();
    } catch (err: any) {
      addLog(`[ENGINE] ⚠️ Queue stop issue: ${err.message}`);
    }
    queueWorkerStarted = false;

    try {
      followUpEngine.stopAll();
    } catch (err: any) {
      addLog(`[ENGINE] ⚠️ Follow-up stop failed: ${err.message}`);
    }

    processedLeads.clear();
    try {
      processedDomains.clear();
    } catch {
      /* ignore */
    }

    eventEmitter.setCurrentState("STOPPED");
    eventEmitter.emit("campaign_stopped", { timestamp: Date.now() });
  },

  async startCampaign(config: any) {
    addLog(`[CAMPAIGN] ▶ START_REQUEST: Received campaign start request`);

    if (!isEngineActive()) {
      const message = "Start the engine before running a campaign";
      addLog(`[CAMPAIGN] ❌ ${message}`);
      return {
        status: "FAILED",
        message,
        retryable: false,
      };
    }

    if (this.isRunning && status === "running") {
      addLog(`[CAMPAIGN] ⚠️  Already running - rejecting duplicate start`);
      return {
        status: "ALREADY_RUNNING",
        message: "Campaign is already running",
        retryable: true,
      };
    }

    if (this.isRunning && status !== "running") {
  addLog(`[CAMPAIGN] ⚠️ Invalid campaign state detected before start: isRunning=true, status=${status}. Resetting state.`);
  this.isRunning = false;
  status = "ready";
}

/**
 * 1. VALIDATE CONFIG FIRST (NO SIDE EFFECTS YET)
 */
if (!config?.config || !config.config.country || typeof config.config.maxLeads !== "number") {
  lastError = "Missing authoritative campaign config - country and maxLeads required";
  addLog("[START] " + lastError);
  addLog(`[CAMPAIGN] Invalid config - country: ${config?.config?.country}, maxLeads: ${config?.config?.maxLeads}`);

  return {
    status: "FAILED",
    message: "Campaign start requires full config from dashboard (country and maxLeads)",
    retryable: false,
  };
}

/**
 * 2. HARD RESET EVERYTHING BEFORE STARTING
 */
addLog(`[CAMPAIGN] 🧹 Resetting campaign state before start`);

this.isRunning = false;
status = "stopped";
lastError = null;

OpenWebLeadProvider.resetProviderHealth?.();
processedLeads.clear();
processedDomains?.clear();
queueEngine.clear?.();
queuePersistence.clearAll?.();

/**
 * small safety delay to allow async loops to settle
 */
await new Promise(r => setTimeout(r, 150));

/**
 * 3. NOW START CLEANLY
 */
this.isRunning = true;
status = "running";

eventEmitter.setCurrentState("RUNNING");
addLog(`[CAMPAIGN] ▶ Campaign status set to running`);

campaignAbortController = new AbortController();
addLog(`[CAMPAIGN] AbortController initialized for safe cancellation`);

/**
 * 4. START WORKER AFTER STATE IS CLEAN
 */
try {
  await ensureQueueWorker();
} catch (error: any) {
  this.isRunning = false;
  status = "ready";
  lastError = error?.message || "Failed to ensure queue worker";

  addLog(`[CAMPAIGN] ❌ Queue worker failed: ${lastError}`);

  return {
    status: "FAILED",
    message: lastError,
    retryable: true,
  };
}



    // Clear processed leads tracking for new campaign
    processedLeads.clear();
    logs = [];

    addLog(`[CAMPAIGN] ▶ Starting campaign loop`);
    
    // Start the campaign loop in background
    let loopStarted = false;
    campaignLoopPromise = (async () => {
      try {
        loopStarted = true;
        await this.runRealCampaignEngine(config);
      } catch (err: any) {
        lastError = err?.message || "Unknown campaign error";
        addLog(`[CAMPAIGN LOOP ERROR] ${lastError}`);
        if (this.isRunning) {
          this.isRunning = false;
          status = "ready";
        }
      }
    })();

    // Give the loop a moment to start (100ms should be enough for sync initialization)
    await new Promise(r => setTimeout(r, 10));
    
    if (!loopStarted) {
      this.isRunning = false;
      status = "ready";
      lastError = "Campaign loop failed to start";
      addLog(`[CAMPAIGN] ❌ ${lastError}`);
      return {
        status: "FAILED",
        message: lastError,
        retryable: true,
      };
    }

    addLog(`[CAMPAIGN] ✅ Campaign started and ready for discovery`);
    
    // RETURN SUCCESS IMMEDIATELY - Background loop handles the rest
    return {
      status: "SUCCESS",
      message: "Campaign started successfully - processing in background",
      data: {
        country: config.config?.country,
        industries: config.config?.industries,
        maxLeads: config.config?.maxLeads,
      },
      retryable: false
    };
  },

  async reinitialiseServices() {
    addLog(`[SERVICE RECOVERY] Reinitialising all services...`);
    
    // Reinitialise queue engine
    try {
      // Clear existing queue and restart worker
      const currentQueue = queueEngine.getQueue();
      if (currentQueue.length > 0) {
        addLog(`[SERVICE RECOVERY] Clearing ${currentQueue.length} pending jobs`);
      }
      addLog(`[SERVICE RECOVERY] Queue engine reinitialised`);
    } catch (error: any) {
      addLog(`[SERVICE RECOVERY] Queue engine reinitialisation failed: ${error.message}`);
    }
    
    // Reinitialise follow-up engine
    try {
      followUpEngine.stopAll(); // Clear any existing states
      addLog(`[SERVICE RECOVERY] Follow-up engine reinitialised`);
    } catch (error: any) {
      addLog(`[SERVICE RECOVERY] Follow-up engine reinitialisation failed: ${error.message}`);
    }
    
    // Reset event emitter state
    eventEmitter.setCurrentState('IDLE');
    addLog(`[SERVICE RECOVERY] Event emitter reset`);
    
    addLog(`[SERVICE RECOVERY] All services reinitialised successfully`);
  },

  async runRealCampaignEngine(config: any) {
    if (!isEngineActive()) return;
    addLog(`[CAMPAIGN] ▶ Campaign loop started`);
    let consecutiveEmptyDiscoveryCycles = 0;

    // Persistent cross-cycle lead pool (clusters by root domain)
    type LeadVariant = PremiumBatchItem & { path?: string };
    type LeadCluster = {
      domain: string;
      variants: LeadVariant[];
      bestScoreVariant: LeadVariant;
      emailCoverage: Set<string>;
    };

    const accumulatedLeadPool: Map<string, LeadCluster> = new Map();
    let cycleIndex = 0;
    let stagnationCounter = 0;
    const flushThreshold = config.config?.flushThreshold ?? 5; // pooled flush threshold (10-30 clusters)
    const maxCyclesFromConfig = config.config?.maxCycles ?? 10;
    const emailWeight = config.config?.emailWeight ?? 1.5;
    const flushScoreThreshold = config.config?.flushScoreThreshold ?? 75; // weighted score trigger

    function getHostname(urlStr: string) {
      try {
        return new URL(urlStr).hostname.toLowerCase();
      } catch {
        return urlStr.toLowerCase();
      }
    }

    function getRootDomain(hostname: string) {
      const parts = hostname.split(".").filter(Boolean);
      if (parts.length <= 2) return hostname;
      // simple heuristic to handle common 2nd-level TLDs (co.uk, com.au)
      const second = parts[parts.length - 2];
      const last = parts[parts.length - 1];
      if (second.length <= 3 && last.length <= 3) {
        return parts.slice(-3).join(".");
      }
      return parts.slice(-2).join(".");
    }

    while (
      this.isRunning &&
      status === "running" &&
      !campaignAbortController?.signal.aborted &&
      isEngineActive()
    ) {
      try {
        eventEmitter.setCurrentState('DISCOVERING');
        eventEmitter.emit('search_started', {
          country: config.config?.country,
          industries: config.config?.industries || [],
        });
        eventEmitter.emit('discovery_active', {
          country: config.config?.country,
          industries: config.config?.industries || [],
        });
        // CHECK STATUS BEFORE EVERY ITERATION
        if (status !== "running" || !this.isRunning) {
          addLog(`[LOOP] Status check: stopping (status=${status}, isRunning=${this.isRunning})`);
          break;
        }
        if (!isEngineActive()) {
          addLog(`[LOOP] Engine inactive — stopping`);
          break;
        }

        // 1. RULE CHECK (optional if already done in start)

        // 2. DISCOVERY
        const { discoverRealLeads } = await import("../../core/real-discovery.service.js");

        // CHECK STATUS BEFORE DISCOVERY
        if (status !== "running") {
          addLog(`[LOOP] Aborting discovery - status changed to ${status}`);
          break;
        }

        addLog(`[CAMPAIGN] ▶ Lead discovery started`);
        const discoveryResult = await discoverRealLeads({
          country: config.config?.country,
          city: config.config?.city,
          industries: config.config?.industries || [],
          maxLeads: config.config?.maxLeads,
        }, campaignAbortController?.signal);

        // CHECK STATUS AFTER DISCOVERY
        if (status !== "running") {
          addLog(`[LOOP] Aborting after discovery - status changed to ${status}`);
          break;
        }

        let leads = Array.isArray(discoveryResult) ? discoveryResult : [];

        const { MIN_CYCLE_DOMAINS: minDiscoveryYield } = await import(
          "../../core/real-discovery.service.js"
        );

        if (leads.length < minDiscoveryYield) {
          consecutiveEmptyDiscoveryCycles = leads.length === 0 ? consecutiveEmptyDiscoveryCycles + 1 : 0;

          addLog(
            `[YIELD LOCK] ${leads.length}/${minDiscoveryYield} domains — DEGRADED cycle, switching fallback mode`,
          );

          if (consecutiveEmptyDiscoveryCycles >= 3) {
            addLog(
              `[LOOP] 3 consecutive empty discovery cycles detected — pausing worker for 10s and resetting provider state`,
            );
            eventEmitter.setCurrentState('BACKOFF');
            await sleep(10000);
            const { resetOpenWebProviderState } = await import(
              "../../core/real-discovery.service.js"
            );
            resetOpenWebProviderState();
            consecutiveEmptyDiscoveryCycles = 0;
          } else {
            addLog(
              `[LOOP] Degraded discovery fallback active — maintaining DISCOVERING state`,
            );
            await sleep(2000);
          }

          continue;
        }

        consecutiveEmptyDiscoveryCycles = 0;

        if (!leads.length) {
          addLog("[LOOP] Discovery returned no leads — expanding search immediately");
          await sleep(2000);
          continue;
        }

        addLog(`[LOOP] DISCOVERY → ${leads.length} raw candidate(s)`);
        eventEmitter.emit('discovery_completed', {
          country: config.config?.country,
          industries: config.config?.industries || [],
          leadsFound: leads.length,
        });
        eventEmitter.setCurrentState('PROCESSING');
        eventEmitter.emit('worker_stage', {
          stage: 'PROCESSING',
          details: `Processing ${leads.length} discovery candidates`,
          leadsFound: leads.length,
          country: config.config?.country,
          industries: config.config?.industries || [],
          timestamp: Date.now(),
        });
        eventEmitter.emit('SERP_RESULTS', {
          country: config.config?.country,
          industries: config.config?.industries || [],
          count: leads.length,
        });

        cycleIndex += 1;
        const premiumBatch: PremiumBatchItem[] = [];
        const fallbackInput: PremiumBatchItem[] = [];
        let rejectedCount = 0;
        let fallbackInputCount = 0;
        let newAddedThisCycle = 0;
        let confirmedStagedThisCycle = 0;

        // SCORING → DEDUPLICATION → BATCH FORMATION → EMAIL QUEUE
        for (const lead of leads) {
          // CHECK STATUS BEFORE PROCESSING EACH LEAD
          if (!this.isRunning || status !== "running" || campaignAbortController?.signal.aborted) {
            addLog(`[LOOP] Stopping lead processing - status=${status}`);
            break;
          }

          try {
            // VALIDATION & CONTACT CHECK
            const rawWebsite = (lead as any).website || (lead as any).url;
            const websiteValidation = validateBusinessWebsiteForLead(rawWebsite, {
              name: (lead as any).companyName,
              industry: (lead as any).industry,
            });

            if (!websiteValidation.valid || !websiteValidation.normalizedUrl) {
              continue;
            }

            const website = websiteValidation.normalizedUrl;

            eventEmitter.emit('website_found', {
              website,
              companyName: (lead as any).companyName,
              industry: (lead as any).industry,
            });

            let hostnameKey = "";
            try {
              hostnameKey = new URL(website).hostname;
              if (isDomainInCooldown(hostnameKey)) {
                continue;
              }
            } catch {}

            const evaluatePreContactRelevance = (): { valid: boolean; reason?: string } => {
              const PRE_CONTACT_PLATFORM_WHITELIST = [
                "todayshomeowner",
                "thisoldhouse",
                "bobvila",
                "familyhandyman",
                "angieslist",
                "angi",
                "homeadvisor",
                "thumbtack",
                "homeguide",
                "networx",
                "porch",
                "homeblue",
                "modernize",
                "houzz",
                "yelp",
                "bbb",
                "yellowpages",
                "superpages",
                "manta",
                "chamberofcommerce",
                "citysearch",
                "bark",
                "taskrabbit",
                "fixr",
                "improvenet",
                "remodelingexpense",
                "costhelper",
                "homewyse",
              ] as const;

              const INDUSTRY_EXPANDED_DOMAIN_SIGNALS: Record<string, readonly string[]> = {
                plumb: [
                  "sewer",
                  "drain",
                  "pipe",
                  "backflow",
                  "waterheater",
                  "leak",
                  "fixture",
                  "faucet",
                  "toilet",
                  "bathroom",
                  "kitchen",
                  "hvac",
                  "heating",
                  "cooling",
                  "mechanical",
                  "engineer",
                  "contractor",
                  "handyman",
                  "homeservice",
                  "homerepair",
                  "homeimprovement",
                  "property",
                  "facility",
                  "building",
                  "restoration",
                  "remediation",
                  "waterproof",
                  "flood",
                  "plumb",
                  "plumbing",
                  "plumber",
                  "rooter",
                  "septic",
                  "valve",
                  "pump",
                  "boiler",
                  "sprinkler",
                  "hydro",
                  "flow",
                  "water",
                  "thermal",
                  "thermo",
                  "heat",
                  "cool",
                  "air",
                  "duct",
                  "vent",
                  "exhaust",
                  "filter",
                ],
                roof: [
                  "roof",
                  "roofing",
                  "roofer",
                  "shingle",
                  "gutter",
                  "siding",
                  "exterior",
                  "contractor",
                  "storm",
                  "leak",
                  "repair",
                  "restoration",
                ],
                hvac: [
                  "hvac",
                  "heating",
                  "cooling",
                  "furnace",
                  "airconditioning",
                  "airconditioner",
                  "thermal",
                  "thermo",
                  "duct",
                  "vent",
                  "mechanical",
                  "climate",
                ],
                electric: [
                  "electric",
                  "electrical",
                  "electrician",
                  "lighting",
                  "wiring",
                  "power",
                  "energy",
                ],
                landscap: [
                  "landscape",
                  "landscaping",
                  "lawn",
                  "tree",
                  "garden",
                  "yard",
                  "outdoor",
                  "mowing",
                  "irrigation",
                ],
                restaurant: [
                  "restaurant",
                  "cafe",
                  "bistro",
                  "grill",
                  "pizza",
                  "diner",
                  "eatery",
                  "kitchen",
                  "catering",
                  "food",
                ],
                dental: ["dental", "dentist", "orthodont", "oral", "smile", "teeth"],
                legal: ["legal", "law", "lawyer", "attorney", "counsel", "litigation"],
                "real estate": ["realestate", "realty", "realtor", "homes", "property", "housing"],
              };

              const hostname = hostnameKey.toLowerCase().replace(/^www\./, "");
              const normalizedHostname = hostname.replace(/[^a-z0-9]+/g, " ");
              const compactHostname = normalizedHostname.replace(/\s+/g, "");
              const targetCountry = String(config.config?.country ?? "").trim().toLowerCase();
              const campaignIndustries = Array.isArray(config.config?.industries)
                ? config.config.industries.filter(
                    (industry: unknown): industry is string =>
                      typeof industry === "string" && industry.trim().length > 0,
                  )
                : [];
              const activeIndustry = (campaignIndustries.join(" ") || String((lead as any).industry ?? "")).trim();
              const normalizedIndustry = activeIndustry.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

              const compactDiscoveryContext = [
                (lead as any).sourceQuery,
                (lead as any).category,
                (lead as any).address,
              ]
                .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
                .join(" ")
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, "");

              if (targetCountry === "united states" || targetCountry === "usa" || targetCountry === "us") {
                const nonUsCountryTlds = [
                  ".co.zm",
                  ".org.zm",
                  ".co.uk",
                  ".de",
                  ".fr",
                  ".ae",
                  ".zm",
                  ".gp",
                  ".ai",
                  ".uk",
                  ".ca",
                  ".au",
                  ".in",
                  ".pk",
                  ".ng",
                  ".za",
                  ".br",
                  ".ru",
                  ".cn",
                  ".jp",
                  ".nl",
                  ".es",
                  ".it",
                  ".mx",
                ];
                const matchedTld = nonUsCountryTlds.find((tld) => hostname.endsWith(tld));
                if (matchedTld) {
                  return { valid: false, reason: `non-US country TLD ${matchedTld}` };
                }
              }

              if (hostname.endsWith(".gov") || hostname.includes(".gov.")) {
                return { valid: false, reason: "government portal" };
              }

              const irrelevantDomains = [
                ["google", "search engine infrastructure"],
                ["gmail", "email provider"],
                ["bing", "search engine"],
                ["duckduckgo", "search engine"],
                ["brave", "search engine"],
                ["yahoo", "search engine/email provider"],
                ["facebook", "social platform"],
                ["instagram", "social platform"],
                ["linkedin", "social platform"],
                ["twitter", "social platform"],
                ["youtube", "social platform"],
                ["tiktok", "social platform"],
                ["reddit", "forum/social platform"],
                ["pinterest", "social platform"],
                ["poki", "gaming site"],
                ["tenforums", "forum"],
                ["pcastuces", "forum"],
                ["forum", "forum"],
                ["postleitzahl", "zip-code directory"],
                ["wogibtes", "geo directory"],
                ["zipcode", "zip-code directory"],
                ["postcode", "zip-code directory"],
                ["mapquest", "map/geo directory"],
                ["openstreetmap", "map/geo directory"],
                ["geonames", "map/geo directory"],
                ["newsbreak", "news aggregator"],
                ["feedly", "news aggregator"],
                ["flipboard", "news aggregator"],
                ["indeed", "job board"],
                ["ziprecruiter", "job board"],
                ["glassdoor", "job board"],
                ["monster", "job board"],
              ];
              const blocked = irrelevantDomains.find(([token]) => compactHostname.includes(token));
              if (blocked) {
                return { valid: false, reason: blocked[1] };
              }

              if (normalizedIndustry) {
                if (PRE_CONTACT_PLATFORM_WHITELIST.some((token) => compactHostname.includes(token))) {
                  return { valid: true };
                }

                const industryTokens = normalizedIndustry.split(/\s+/).filter((token: string) => token.length > 2);
                const industryCategoryKeys = Object.keys(INDUSTRY_EXPANDED_DOMAIN_SIGNALS);
                const matchedIndustryKey = industryCategoryKeys.find((key) => normalizedIndustry.includes(key));
                const expandedSignals = matchedIndustryKey
                  ? [...INDUSTRY_EXPANDED_DOMAIN_SIGNALS[matchedIndustryKey]]
                  : [];
                const industrySignals = [...new Set([...industryTokens, ...expandedSignals])]
                  .map((signal) => signal.replace(/[^a-z0-9]+/g, ""))
                  .filter((signal) => signal.length > 2);

                const hasIndustrySignal = industrySignals.some((signal) => compactHostname.includes(signal));
                if (hasIndustrySignal) {
                  return { valid: true };
                }

                const hasQueryIntentSignal =
                  compactDiscoveryContext.length > 0 &&
                  industrySignals.some((signal) => compactDiscoveryContext.includes(signal));
                if (hasQueryIntentSignal) {
                  addLog(
                    `[LOOP] PRE_CONTACT_SOFT_PASS: ${hostname} — query-intent match, proceeding to contact validation`,
                  );
                  return { valid: true };
                }

                return { valid: false, reason: `no ${activeIndustry} relevance signal in domain` };
              }

              return { valid: true };
            };

            const relevanceCheck = evaluatePreContactRelevance();
            if (!relevanceCheck.valid) {
              addLog(`[LOOP] PRE_CONTACT_REJECTED: ${website} - ${relevanceCheck.reason}`);
              continue;
            }

            eventEmitter.emit('validating_contact', { website });
            const contactCheck = await checkContactInfo(website);
            const candidateEmails = [
              (lead as any).email,
              ...(contactCheck.emails || []),
            ].filter((value): value is string => typeof value === "string" && value.trim().length > 0);

            let email: string | undefined;
            for (const candidateEmail of candidateEmails) {
              const emailValidation = validateBusinessEmailForWebsite(candidateEmail, website);
              if (emailValidation.valid && emailValidation.normalizedEmail) {
                email = emailValidation.normalizedEmail;
                break;
              }
            }

            if (!email) {
              eventEmitter.emit('no_contact_found', {
                website,
                reason: 'No validated business email found',
              });
              continue;
            }

            const leadGate = validateLeadValidationGate({
              websiteUrl: website,
              name: (lead as any).companyName,
              industry: (lead as any).industry,
              email,
              phone: (lead as any).phone,
              requireContact: true,
              gateMode: "send",
            });

            if (!leadGate.valid) {
              addLog(
                `[LOOP] ❌ LEAD_GATE_REJECTED: ${website} - condition ${leadGate.failedCondition ?? "?"}: ${leadGate.reason}`,
              );
              eventEmitter.emit('LEAD_REJECTED', {
                website,
                reason: leadGate.reason,
                details: leadGate.failedCondition,
              });
              rejectedCount += 1;
              continue;
            }

            const quality = scoreLeadQuality({
              websiteUrl: website,
              companyName: (lead as any).companyName,
              industry: (lead as any).industry,
              gatePassed: true,
              hasVerifiedEmail: true,
              contactSourcePages: contactCheck.sourcePages,
              phone: (lead as any).phone,
            });

            if (
              quality.status === "rejected" ||
              quality.quality_score < FALLBACK_PROMOTION_THRESHOLD
            ) {
              eventEmitter.emit('LEAD_REJECTED', {
                website,
                reason: 'Quality threshold not met',
                details: quality,
              });
              rejectedCount += 1;
              continue;
            }

            const isPremiumLead =
              quality.status === "premium" &&
              quality.quality_score >= PREMIUM_SCORE_THRESHOLD;
            const isFallbackInput =
              !isPremiumLead &&
              quality.quality_score >= FALLBACK_PROMOTION_THRESHOLD;

            if (!isPremiumLead && !isFallbackInput) {
              eventEmitter.emit('LEAD_REJECTED', {
                website,
                reason: 'Lead was not eligible for premium or fallback staging',
                details: { quality: quality.quality_score, status: quality.status },
              });
              rejectedCount += 1;
              continue;
            }

            if (isFallbackInput) {
              fallbackInputCount += 1;
            }

            eventEmitter.emit('email_detected', { website, email, quality_score: quality.quality_score });
            addLog(`[LOOP] ✅ CONTACT_CONFIRMED: ${website} - ${email}`);

            // SCORING GATE
            eventEmitter.setCurrentState('SCORING');
            eventEmitter.emit('worker_stage', {
              stage: 'SCORING',
              details: `Scoring and analyzing ${website}`,
              website,
              quality_score: quality.quality_score,
              timestamp: Date.now(),
            });

            // INTELLIGENCE GATE
            eventEmitter.setCurrentState('ANALYZING');
            eventEmitter.emit('lighthouse_started', { website });
            const scanResult = await analyzeWebsite(website);
            eventEmitter.emit('lighthouse_completed', {
              website,
              performance: scanResult.performance,
              seo: scanResult.seo
            });

            const validIssues = scanResult.issues.filter(
              (issue): issue is string => Boolean(issue)
            );

            const report = generateReport({
              url: website,
              performance: scanResult.performance,
              seo: scanResult.seo,
              accessibility: scanResult.accessibility,
              bestPractices: scanResult.bestPractices,
              issues: validIssues,
            });

            const intelligenceScore = Math.round(
              (scanResult.performance * 0.4) +
              (scanResult.seo * 0.3) +
              (scanResult.accessibility * 0.2) +
              (scanResult.bestPractices * 0.1)
            );

            eventEmitter.emit('intelligence_complete', {
              website,
              intelligenceScore,
              performance: scanResult.performance,
              seo: scanResult.seo,
              accessibility: scanResult.accessibility,
              bestPractices: scanResult.bestPractices,
              issuesCount: validIssues.length,
              outreachAngle: report.outreachAngle
            });

            // DECISION
let decision = makeDecision({
  lead: {
    ...lead,
    website,
    email,
    quality_score: quality.quality_score,
    qualityStatus: isPremiumLead ? "premium" : "low_priority",
  },
  websiteReport: scanResult,
});

let finalDecisionLabel: string = decision.action;

const finalGateText = normalizeFinalGateText(
  [
    website,
    ...(contactCheck?.sourcePages ?? []),
    scanResult?.raw ? JSON.stringify(scanResult.raw) : "",
    lead?.companyName,
  ]
    .filter(Boolean)
    .join(" ")
);

/**
 * 📍 LOCATION CONTEXT
 */
const targetCity =
  typeof config.config?.city === "string"
    ? config.config.city.trim()
    : "";

const explicitLeadCity =
  ["city", "locationCity", "businessCity"]
    .map((field) =>
      typeof (lead as any)?.[field] === "string"
        ? (lead as any)[field].trim()
        : ""
    )
    .find(Boolean) ?? "";

/**
 * 🏢 INDUSTRY CONTEXT (SAFE + NON-EXPLODING)
 */
const campaignIndustry =
  Array.isArray(config.config?.industries)
    ? config.config.industries.find(
        (i: unknown) => typeof i === "string" && i.trim()
      )
    : undefined;

const targetIndustry =
  (typeof campaignIndustry === "string"
    ? campaignIndustry
    : (lead as any)?.industry || ""
  ).trim();

const normalizedIndustry = normalizeFinalGateText(targetIndustry);

/**
 * SIMPLE INDUSTRY SIGNALS (NO KEYWORD EXPLOSION)
 */
const industrySignals = normalizedIndustry
  ? [normalizedIndustry]
  : [];

/**
 * 🚫 CITY GUARD (soft rejection only)
 */
if (
  decision.action === "SEND" &&
  targetCity &&
  explicitLeadCity &&
  normalizeFinalGateText(explicitLeadCity) !== normalizeFinalGateText(targetCity)
) {
  decision = {
    ...decision,
    action: "SKIP",
    reason: "city mismatch",
    confidence: 1,
    delayMs: 0,
  };

  finalDecisionLabel = "REJECTED";
}

/**
 * 🚫 INDUSTRY GUARD (expanded signal matching)
 */
const matchedIndustrySignal =
  decision.action === "SEND" && targetIndustry
    ? findIndustryGateSignal(finalGateText, targetIndustry)
    : null;

const industryMismatch =
  decision.action === "SEND" && targetIndustry && !matchedIndustrySignal;

if (industryMismatch) {
  addLog(
    `[INDUSTRY GATE] Rejected: ${website} — no industry signal found for: ${targetIndustry}`,
  );
  decision = {
    ...decision,
    action: "SKIP",
    reason: `no industry signal found for: ${targetIndustry}`,
    confidence: 1,
    delayMs: 0,
  };

  finalDecisionLabel = "REJECTED";
} else if (matchedIndustrySignal) {
  addLog(
    `[INDUSTRY GATE] Passed: ${website} — matched signal: ${matchedIndustrySignal} for industry: ${targetIndustry}`,
  );
}

/**
 * 📡 EVENTS
 */
eventEmitter.emit("ai_analysis_done", {
  website,
  decision: finalDecisionLabel,
  reason: decision.reason,
});

if (decision.action !== "SEND") {
  eventEmitter.emit("outreach_rejected", {
    website,
    reason: decision.reason,
  });

  eventEmitter.emit("LEAD_REJECTED", {
    website,
    reason: decision.reason,
    details: { stage: "decision" },
  });

  continue;
}

// OUTREACH GATE
eventEmitter.setCurrentState("SENDING_OUTREACH");

eventEmitter.emit("outreach_initiated", {
  website,
  email,
  intelligenceScore,
});

            try {
              const finalEmailValidation = validateBusinessEmailForWebsite(email, website);
              if (!finalEmailValidation.valid || !finalEmailValidation.normalizedEmail) {
                eventEmitter.emit('outreach_rejected', {
                  website,
                  reason: finalEmailValidation.reason
                });
                eventEmitter.emit('LEAD_REJECTED', {
                  website,
                  reason: finalEmailValidation.reason,
                  details: { stage: 'final_email_validation' },
                });
                continue;
              }

              // MESSAGE
              eventEmitter.emit('outreach_generated', { website });
              const message = generateMessage({
                website,
                industry: (lead as any).industry || "business",
                issue: report.weaknesses?.[0] || "website performance",
                report,
              });

              const stagedItem: PremiumBatchItem = {
                website,
                email: finalEmailValidation.normalizedEmail,
                subject: message.subject,
                body: message.body,
                companyName: (lead as any).companyName || website,
                quality_score: quality.quality_score,
              };

              // MERGE into persistent accumulated pool (clustered by root domain)
              const hostname = getHostname(stagedItem.website || "");
              const root = getRootDomain(hostname);
              const clusterKey = root;
              const path = (() => {
                try {
                  return new URL(stagedItem.website).pathname || "/";
                } catch {
                  return "/";
                }
              })();

              const variant: LeadVariant = { ...stagedItem, path };

              const cluster = accumulatedLeadPool.get(clusterKey);
              if (!cluster) {
                accumulatedLeadPool.set(clusterKey, {
                  domain: root,
                  variants: [variant],
                  bestScoreVariant: variant,
                  emailCoverage: new Set(variant.email ? [variant.email] : []),
                });
                newAddedThisCycle += 1;
              } else {
                const fingerprint = `${variant.website}|${variant.email ?? ""}`;
                const exists = cluster.variants.find(v => `${v.website}|${v.email ?? ""}` === fingerprint);
                if (!exists) {
                  cluster.variants.push(variant);
                  if (variant.email) cluster.emailCoverage.add(variant.email);
                  if (variant.quality_score > cluster.bestScoreVariant.quality_score) {
                    cluster.bestScoreVariant = variant;
                  }
                  newAddedThisCycle += 1;
                } else {
                  // update existing variant if score improved
                  if (variant.quality_score > exists.quality_score) {
                    Object.assign(exists, variant);
                    if (variant.quality_score > cluster.bestScoreVariant.quality_score) {
                      cluster.bestScoreVariant = exists;
                    }
                  }
                  if (variant.email) cluster.emailCoverage.add(variant.email);
                }
              }

              if (isPremiumLead) {
                premiumBatch.push(stagedItem);
              } else {
                fallbackInput.push(stagedItem);
              }
              confirmedStagedThisCycle += 1;

              if (isPremiumLead) {
                addLog(`[LOOP] ✅ PREMIUM_STAGED (pooled): ${website} (score ${quality.quality_score})`);
                eventEmitter.emit('LEAD_ACCEPTED', {
                  website,
                  email: stagedItem.email,
                  quality_score: quality.quality_score,
                  class: 'premium',
                });
              } else {
                addLog(`[LOOP] ✅ FALLBACK_STAGED (pooled): ${website} (score ${quality.quality_score})`);
                eventEmitter.emit('LEAD_ACCEPTED', {
                  website,
                  email: stagedItem.email,
                  quality_score: quality.quality_score,
                  class: 'fallback',
                });
              }
            } catch (error: any) {
              eventEmitter.emit('email_sent_failed', {
                website,
                email,
                reason: error?.message || 'Unknown error'
              });
              addLog(`[LOOP] ❌ EMAIL_FAILED: ${website} - ${error?.message}`);
            }

            await new Promise((r) => setTimeout(r, 500));
          } catch (err: any) {
            addLog(`[ERROR] Processing lead - ${err.message}`);
          }
        }

        // Update stagnation counter based on pool additions
        if (newAddedThisCycle < 3) {
          stagnationCounter += 1;
        } else {
          stagnationCounter = 0;
        }

        // Decide flush conditions for pooled clustering + weighted score
        let sendClass: ActiveSendClass | "none" = "none";
        const clusterCount = accumulatedLeadPool.size;
        const totalVariantCount = Array.from(accumulatedLeadPool.values()).reduce((s, c) => s + c.variants.length, 0);
        const emailConfirmedVariants = Array.from(accumulatedLeadPool.values()).reduce(
          (s, c) => s + c.variants.filter(v => !!v.email).length,
          0,
        );

        const flushScore = Array.from(accumulatedLeadPool.values()).reduce((sum, c) => {
          const best = c.bestScoreVariant?.quality_score ?? 0;
          const weight = c.emailCoverage.size > 0 ? emailWeight : 1;
          return sum + best * weight;
        }, 0);

        const shouldPerCycleConfirmedFlush = confirmedStagedThisCycle >= 1;

        const shouldForceFlush =
          shouldPerCycleConfirmedFlush ||
          clusterCount >= (config.config?.flushThreshold ?? flushThreshold) ||
          stagnationCounter >= 3 ||
          cycleIndex >= maxCyclesFromConfig ||
          flushScore >= (config.config?.flushScoreThreshold ?? flushScoreThreshold);

        if (shouldPerCycleConfirmedFlush) {
          addLog(
            `[FLUSH] Per-cycle confirmed contact flush triggered — dispatching ${confirmedStagedThisCycle} staged lead(s)`,
          );
        }

        // Build candidate variants prioritized by premium clusters and variant quality
        const candidates: Array<{ clusterKey: string; variant: LeadVariant; isPremium: boolean }> = [];
        for (const [k, cluster] of Array.from(accumulatedLeadPool.entries())) {
          for (const v of Array.from(cluster.variants)) {
            const isPremium = v.quality_score >= PREMIUM_SCORE_THRESHOLD || cluster.bestScoreVariant.quality_score >= PREMIUM_SCORE_THRESHOLD;
            candidates.push({ clusterKey: k, variant: v, isPremium });
          }
        }

        candidates.sort((a, b) => {
          if (a.isPremium !== b.isPremium) return a.isPremium ? -1 : 1;
          const qa = a.variant.quality_score ?? 0;
          const qb = b.variant.quality_score ?? 0;
          const ea = a.variant.email ? 1 : 0;
          const eb = b.variant.email ? 1 : 0;
          if (qa !== qb) return qb - qa;
          return eb - ea;
        });

        const removeStagedItemsFromPool = (items: PremiumBatchItem[]) => {
          for (const item of items) {
            const clusterKey = getRootDomain(getHostname(item.website || ""));
            const cluster = accumulatedLeadPool.get(clusterKey);
            if (!cluster) continue;
            const idx = cluster.variants.findIndex(
              (v) => v.website === item.website && (v.email || "") === (item.email || ""),
            );
            if (idx < 0) continue;
            cluster.variants.splice(idx, 1);
            if (cluster.variants.length === 0) {
              accumulatedLeadPool.delete(clusterKey);
            } else {
              cluster.emailCoverage = new Set(
                cluster.variants.filter((v) => !!v.email).map((v) => v.email!),
              );
              cluster.bestScoreVariant = cluster.variants.reduce(
                (best, v) => (v.quality_score > best.quality_score ? v : best),
                cluster.variants[0],
              );
            }
          }
        };

        if (premiumBatch.length > 0 || fallbackInput.length > 0) {
          const cycleStagedSnapshot = [...premiumBatch, ...fallbackInput];
          sendClass = executeCycleBatchLock(premiumBatch, fallbackInput, addLog);
          if (sendClass !== "none") {
            removeStagedItemsFromPool(cycleStagedSnapshot);
          }
        }

        if (
          sendClass === "none" &&
          candidates.length > 0 &&
          (shouldForceFlush || candidates.some((c) => c.isPremium))
        ) {
          const toFlush = candidates.slice(0, PREMIUM_BATCH_MAX);
          const batchItems = toFlush.map((t) => t.variant);

          // Remove flushed variants from clusters
          for (const t of toFlush) {
            const cluster = accumulatedLeadPool.get(t.clusterKey);
            if (!cluster) continue;
            const idx = cluster.variants.findIndex(
              (v) => v.website === t.variant.website && (v.email || "") === (t.variant.email || ""),
            );
            if (idx >= 0) cluster.variants.splice(idx, 1);
            // rebuild bestScoreVariant and emailCoverage
            if (cluster.variants.length === 0) {
              accumulatedLeadPool.delete(t.clusterKey);
            } else {
              cluster.emailCoverage = new Set(
                cluster.variants.filter((v) => !!v.email).map((v) => v.email!),
              );
              cluster.bestScoreVariant = cluster.variants.reduce(
                (best, v) => (v.quality_score > best.quality_score ? v : best),
                cluster.variants[0],
              );
            }
          }

          const hasPremium = batchItems.some((i) => i.quality_score >= PREMIUM_SCORE_THRESHOLD);
          flushSendBatch(batchItems, hasPremium ? "premium_batch" : "promoted_fallback_batch", addLog);
          sendClass = hasPremium ? "premium_batch" : "promoted_fallback_batch";
        }

        const currentQueue = queueEngine.getState();
        eventEmitter.emit('pipeline_progress', {
          leadsProcessed: leads.length,
          rejectedCount,
          queuedCount: accumulatedLeadPool.size,
          sendClass,
          timestamp: Date.now(),
        });
        eventEmitter.emit('pipeline_metrics', {
          ...currentQueue,
          rejectedCount,
          queuedCount: accumulatedLeadPool.size,
          sendClass,
          timestamp: Date.now(),
        });

        addLog(
          `[LOOP] Cycle lock — rejected: ${rejectedCount}, fallback_input: ${fallbackInputCount}, send_class: ${sendClass}`,
        );

        eventEmitter.setCurrentState('COMPLETE');
        eventEmitter.emit('worker_stage', {
          stage: 'COMPLETE',
          details: `Cycle complete — ${sendClass} / ${rejectedCount} rejected`,
          timestamp: Date.now(),
        });

        // CHECK STATUS BEFORE COOLDOWN
        if (status !== "running") {
          addLog(`[LOOP] Stopping before cooldown - status=${status}`);
          break;
        }

        // 4. COOLDOWN
        addLog("[LOOP] Cycle complete");
        await sleep(3000);
      } catch (err: any) {
        addLog(`[LOOP ERROR] ${err.message}`);
        await sleep(5000);
      }
    }

    if (this.isRunning) {
      this.isRunning = false;
      addLog(`[CAMPAIGN] ▶ Loop exited and isRunning reset to false`);
    }

    if (status === "running") {
      status = engineState === "ready" ? "ready" : "idle";
      addLog(`[CAMPAIGN] ▶ Loop exited; resetting status to ${status}`);
    }

    if (engineState === "ready") {
      eventEmitter.setCurrentState("READY");
    } else if (engineState === "paused") {
      eventEmitter.setCurrentState("PAUSED");
    } else {
      eventEmitter.setCurrentState("IDLE");
    }
    campaignLoopPromise = null;
    addLog(`[LOOP] Campaign loop exited cleanly (status=${status}, isRunning=${this.isRunning})`);
  },

  stopCampaign() {
    addLog("[CAMPAIGN] ■ STOP_REQUEST");

    if (!this.isRunning && status !== "running") {
      addLog("[CAMPAIGN] Not running — no-op");
      return {
        status: "SUCCESS",
        message: "Campaign already stopped",
        retryable: false,
      };
    }

    // Always set these immediately to stop the loop
    this.isRunning = false;
    const previousStatus = status;
    status = engineState === "ready" ? "ready" : "idle";
    lastError = null;

    // Signal abort to stop all in-flight operations
    if (campaignAbortController) {
      try {
        campaignAbortController.abort();
      } catch (e) {
        addLog(`[CAMPAIGN] ⚠️ Abort error: ${(e as Error).message}`);
      }
      campaignAbortController = null;
    }

    // Don't await the loop promise - just clear reference
    campaignLoopPromise = null;

    // Stop countdown timers
    try {
      if (eventEmitter["countdownInterval"]) {
        clearInterval(eventEmitter["countdownInterval"]);
        eventEmitter["countdownInterval"] = undefined;
      }
    } catch {
      /* ignore */
    }

    // Kill any lingering process
    if (campaignProcess) {
      try {
        campaignProcess.kill?.("SIGTERM");
      } catch {
        /* ignore */
      }
      campaignProcess = null;
    }

    // Clear processed leads
    processedLeads.clear();

    // Set correct event emitter state based on engine
    if (engineState === "ready") {
      eventEmitter.setCurrentState("READY");
    } else if (engineState === "paused") {
      eventEmitter.setCurrentState("PAUSED");
    } else {
      eventEmitter.setCurrentState("STOPPED");
    }

    eventEmitter.emit("campaign_stopped", { timestamp: Date.now() });
    addLog(`[CAMPAIGN] ✅ Campaign stopped — engine state: ${engineState}`);

    return {
      status: "SUCCESS",
      message: "Campaign stopped",
      data: {
        engineState,
        campaignStatus: status,
        wasRunning: previousStatus === "running",
      },
      retryable: false,
    };
  },

  /** @deprecated Use stopCampaign or stopEngine */
  stop() {
    return this.stopCampaign();
  },

  /** @deprecated Use startCampaign */
  async start(config: any) {
    return this.startCampaign(config);
  },


  getStatus() {
    return {
      status: status,
      running: this.isRunning,
      engine: {
        state: engineState,
        paused: enginePaused,
      },
      timestamp: Date.now(),
      lastError: lastError,
    };
  },

  getLogs(): { logs: string[] } {
    return {
      logs: logs,
    };
  },
};
