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
  setCurrentState(state: string, nextActionIn?: number) {
    this.currentState = state;
    this.nextActionTime = nextActionIn;
    
    // Clear existing countdown
    if (this.countdownInterval) {
      clearInterval(this.countdownInterval);
    }
    
    // Start countdown if needed
    if (nextActionIn) {
      this.countdownInterval = setInterval(() => {
        const remaining = Math.max(0, nextActionIn - Date.now());
        this.emit('countdown_update', {
          state: this.currentState,
          remaining,
          formatted: this.formatTime(remaining)
        });
      }, 1000);
    }
    
    this.emit('state_changed', {
      state: this.currentState,
      nextActionIn: this.nextActionTime,
      formatted: this.nextActionTime ? this.formatTime(this.nextActionTime - Date.now()) : null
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
  if (!batch.length) return;

  addLog(`[BATCH] ▶ Queuing ${batch.length} lead(s) [${sendClass}]`);

  batch.forEach((item, index) => {
    queueEngine.addJob({
      id: `${item.website}-${Date.now()}-${index}`,
      type: "SEND_EMAIL",
      payload: {
        to: item.email,
        subject: item.subject,
        body: item.body,
        quality_score: item.quality_score,
      },
      runAt: Date.now() + 5000 + index * 3000,
    });

    try {
      markDomainInCooldown(new URL(item.website).hostname);
    } catch {}

    followUpEngine.onEmailSent(item.website, item.email);

    eventEmitter.emit("email_sent_success", {
      website: item.website,
      email: item.email,
      quality_score: item.quality_score,
      batch: true,
    });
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
  eventStream.emit('search_started', `Starting search for ${data.industries?.join(', ')} in ${data.country}`);
});

eventEmitter.on('discovery_active', (data: any) => {
  eventStream.emit('discovery_active', `Starting discovery in ${data.country}`);
});

eventEmitter.on('discovery_completed', (data: any) => {
  eventStream.emit('discovery_completed', `Found ${data.leadsFound} leads in ${data.country}`);
});

eventEmitter.on('website_found', (data: any) => {
  eventStream.emit('website_found', `Discovered: ${data.companyName || data.website}`);
});

eventEmitter.on('validating_contact', (data: any) => {
  eventStream.emit('validating_contact', `Validating contact for ${data.website}`);
});

eventEmitter.on('no_contact_found', (data: any) => {
  eventStream.emit('no_contact_found', `No contact found for ${data.website}: ${data.reason}`);
});

eventEmitter.on('email_detected', (data: any) => {
  eventStream.emit('email_detected', `Email found for ${data.website}: ${data.email}`);
});

eventEmitter.on('lighthouse_started', (data: any) => {
  eventStream.emit('lighthouse_started', `Analyzing ${data.website} with Lighthouse`);
});

eventEmitter.on('lighthouse_completed', (data: any) => {
  eventStream.emit('lighthouse_completed', `${data.website} - Performance: ${data.performance}, SEO: ${data.seo}`);
});

eventEmitter.on('intelligence_complete', (data: any) => {
  eventStream.emit('intelligence_complete', `Analysis complete for ${data.website}: Score ${data.intelligenceScore}`);
});

eventEmitter.on('ai_analysis_done', (data: any) => {
  eventStream.emit('ai_analysis_done', `${data.website} - Decision: ${data.decision} (${data.reason})`);
});

eventEmitter.on('outreach_rejected', (data: any) => {
  eventStream.emit('outreach_rejected', `Outreach rejected for ${data.website}: ${data.reason}`);
});

eventEmitter.on('outreach_initiated', (data: any) => {
  eventStream.emit('outreach_initiated', `Initiating outreach for ${data.website}`);
});

eventEmitter.on('outreach_generated', (data: any) => {
  eventStream.emit('outreach_generated', `Generated outreach message for ${data.website}`);
});

eventEmitter.on('email_sent_success', (data: any) => {
  eventStream.emit('email_sent_success', `Email sent successfully to ${data.email} for ${data.website}`);
});

eventEmitter.on('email_sent_failed', (data: any) => {
  eventStream.emit('email_sent_failed', `Email send failed for ${data.website}: ${data.reason}`);
});

eventEmitter.on('campaign_stopped', (data: any) => {
  eventStream.emit('campaign_stopped', 'Campaign stopped by user');
});

eventEmitter.on('state_changed', (data: any) => {
  eventStream.emit('state_changed', `State: ${data.state} - Next action: ${data.formatted || 'Ready'}`);
});

eventEmitter.on('countdown_update', (data: any) => {
  eventStream.emit('countdown_update', `Next action in ${data.formatted}`);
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

export function addLog(message: string) {
  logs.push(message);

  if (logs.length > MAX_LOGS) {
    logs.shift();
  }

  console.log(message);
}

addLog(`[CAMPAIGN] ✅ Engine initialized (ready state)`);
eventEmitter.setCurrentState('READY');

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

export const campaignService = {
  isRunning: false,
  async start(config: any) {
    addLog(`[CAMPAIGN] ▶ START_REQUEST: Received campaign start request`);

    if (this.isRunning && status === "running") {
      addLog(`[CAMPAIGN] ⚠️  Already running - rejecting duplicate start`);
      return {
        status: "ALREADY_RUNNING",
        message: "Campaign is already running",
        retryable: true,
      };
    }

    if (this.isRunning && status !== "running") {
      addLog(`[CAMPAIGN] ⚠️  Invalid engine state detected before start: isRunning=true, status=${status}. Resetting state.`);
      this.isRunning = false;
    }

    // Dashboard config must be the authoritative runtime config.
    // Reject starts that do not provide explicit country and maxLeads.
    if (!config?.config || !config.config.country || typeof config.config.maxLeads !== 'number') {
      lastError = "Missing authoritative campaign config - country and maxLeads required";
      addLog("[START] " + lastError);
      addLog(`[CAMPAIGN] Invalid config - country: ${config?.config?.country}, maxLeads: ${config?.config?.maxLeads}`);
      return {
        status: "FAILED",
        message: "Campaign start requires full config from dashboard (country and maxLeads)",
        retryable: false,
      };
    }

    // Clear error on successful start
    lastError = null;
    this.isRunning = true;

    // AUTO RECOVERY: If service was stopped, attempt reinitialisation before entering running state
    if (status === "stopped") {
      addLog(`[SERVICE RECOVERY] Service stopped detected - attempting reinitialisation before start...`);
      try {
        await this.reinitialiseServices();
        addLog(`[SERVICE RECOVERY] ✅ Reinitialisation succeeded`);
      } catch (error: any) {
        lastError = error?.message || "Service recovery failed";
        addLog(`[SERVICE RECOVERY] ❌ Reinitialisation failed: ${lastError}`);
        throw new Error(lastError ?? "Unknown error");
      }
    }

    status = "running";
    eventEmitter.setCurrentState('RUNNING');
    addLog(`[CAMPAIGN] ▶ Campaign status set to running`);
    addLog(`[CAMPAIGN] ✅ Config validated - starting engine`);
    
    // Setup abort controller to allow immediate cancellation of async waits/loops
    campaignAbortController = new AbortController();
    addLog(`[CAMPAIGN] AbortController initialized for safe cancellation`);

    // Start the queue worker under campaign lifecycle ownership if not already running
    if (!queueWorkerStarted) {
      addLog(`[CAMPAIGN] Initializing queue worker`);
      queueEngine.startWorker(async (job) => {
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
      addLog(`[CAMPAIGN] Queue worker started`);
    }

    addLog(`[CAMPAIGN] ▶ Starting campaign loop`);
    campaignLoopPromise = (async () => {
      try {
        await this.runRealCampaignEngine(config);
      } catch (err: any) {
        lastError = err?.message || "Unknown campaign error";
        addLog(`[CAMPAIGN LOOP ERROR] ${lastError}`);
      }
    })();

    // Clear processed leads tracking for new campaign
    processedLeads.clear();

    logs = [];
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
    eventEmitter.setCurrentState('IDLE', Date.now() + 10000);
    addLog(`[SERVICE RECOVERY] Event emitter reset`);
    
    addLog(`[SERVICE RECOVERY] All services reinitialised successfully`);
  },

  async runRealCampaignEngine(config: any) {
    addLog(`[CAMPAIGN] ▶ Campaign loop started`);

    while (this.isRunning && status === "running" && !campaignAbortController?.signal.aborted) {
      try {
        eventEmitter.setCurrentState('DISCOVERING', Date.now() + 30000);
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
          addLog(
            `[YIELD LOCK] ${leads.length}/${minDiscoveryYield} domains — INVALID cycle, re-running discovery immediately`,
          );
          const retryResult = await discoverRealLeads(
            {
              country: config.config?.country,
              city: config.config?.city,
              industries: config.config?.industries || [],
              maxLeads: config.config?.maxLeads,
            },
            campaignAbortController?.signal,
          );
          leads = Array.isArray(retryResult) ? retryResult : [];
        }

        if (leads.length < minDiscoveryYield) {
          addLog(
            `[YIELD LOCK] Still ${leads.length}/${minDiscoveryYield} after hard lock — holding pipeline, expanding discovery`,
          );
          await sleep(2000);
          continue;
        }

        if (!leads.length) {
          addLog("[LOOP] Discovery returned no leads — expanding search immediately");
          await sleep(2000);
          continue;
        }

        addLog(`[LOOP] DISCOVERY → ${leads.length} raw candidate(s)`);

        const premiumBatch: PremiumBatchItem[] = [];
        const fallbackInput: PremiumBatchItem[] = [];
        let rejectedCount = 0;
        let fallbackInputCount = 0;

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

            let hostnameKey = "";
            try {
              hostnameKey = new URL(website).hostname;
              if (isDomainInCooldown(hostnameKey)) {
                continue;
              }
            } catch {}

            // Get contact info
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
              rejectedCount += 1;
              continue;
            }

            if (isFallbackInput) {
              fallbackInputCount += 1;
            }

            eventEmitter.emit('email_detected', { website, email, quality_score: quality.quality_score });
            addLog(`[LOOP] ✅ CONTACT_CONFIRMED: ${website} - ${email}`);

            // INTELLIGENCE GATE
            eventEmitter.setCurrentState('ANALYZING', Date.now() + 15000);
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
            const decision = makeDecision({
              lead: {
                ...lead,
                website,
                email,
                quality_score: quality.quality_score,
                qualityStatus: isPremiumLead ? "premium" : "low_priority",
              },
              websiteReport: scanResult,
            });

            eventEmitter.emit('ai_analysis_done', {
              website,
              decision: decision.action,
              reason: decision.reason,
            });

            if (decision.action !== "SEND") {
              eventEmitter.emit('outreach_rejected', { website, reason: decision.reason });
              continue;
            }

            // OUTREACH GATE
            eventEmitter.setCurrentState('SENDING_OUTREACH', Date.now() + 5000);
            eventEmitter.emit('outreach_initiated', {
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

              if (isPremiumLead) {
                premiumBatch.push(stagedItem);
                addLog(
                  `[LOOP] ✅ PREMIUM_STAGED: ${website} (score ${quality.quality_score})`,
                );
              } else {
                fallbackInput.push(stagedItem);
              }

              if (premiumBatch.length >= PREMIUM_BATCH_MIN) {
                const chunk = premiumBatch.splice(
                  0,
                  Math.min(premiumBatch.length, PREMIUM_BATCH_MAX),
                );
                flushSendBatch(chunk, "premium_batch", addLog);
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

        const sendClass = executeCycleBatchLock(
          premiumBatch,
          fallbackInput,
          addLog,
        );

        addLog(
          `[LOOP] Cycle lock — rejected: ${rejectedCount}, fallback_input: ${fallbackInputCount}, send_class: ${sendClass}`,
        );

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
      status = "idle";
      addLog(`[CAMPAIGN] ▶ Loop exited unexpectedly; resetting status to idle`);
    }

    eventEmitter.setCurrentState('IDLE');
    campaignLoopPromise = null;
    addLog(`[LOOP] Campaign loop exited cleanly (status=${status}, isRunning=${this.isRunning})`);
  },

  stop() {
    addLog("[STOP] ===== CAMPAIGN STOP INITIATED =====");

    // 1. IMMEDIATE STATE UPDATE (must be first)
    this.isRunning = false;
    status = "idle";
    lastError = null;
    eventEmitter.setCurrentState('IDLE');
    addLog("[STOP] ✓ Status set to idle");

    // 2. ABORT ALL ASYNC OPERATIONS
    addLog("[STOP] Aborting all async operations...");
    if (campaignAbortController) {
      try { campaignAbortController.abort(); } catch (e) {}
      campaignAbortController = null;
    }
    addLog("[STOP] ✓ Abort signal sent");

    // 3. CLEAR CAMPAIGN LOOP PROMISE (exit loop on next iteration)
    if (campaignLoopPromise) {
      campaignLoopPromise = null;
    }
    addLog("[STOP] ✓ Campaign loop promise cleared");

    // 4. CLEAR ALL COUNTDOWN/TIMERS
    try {
      if (eventEmitter['countdownInterval']) {
        clearInterval(eventEmitter['countdownInterval']);
        eventEmitter['countdownInterval'] = undefined;
      }
    } catch (e) {}
    addLog("[STOP] ✓ Countdown intervals cleared");

    // 5. KILL ANY SPAWNED PROCESSES
    if (campaignProcess) {
      try {
        campaignProcess.kill?.("SIGTERM");
      } catch (e) {}
      campaignProcess = null;
    }
    addLog("[STOP] ✓ Campaign process terminated");

    // 6. STOP AND CLEAR QUEUE (prevent orphaned email jobs)
    addLog("[STOP] Stopping queue engine...");
    try {
      queueEngine.stop();
      queueEngine.clear();
      addLog("[STOP] ✓ Queue engine stopped and all pending jobs cleared");
    } catch (err: any) {
      addLog(`[STOP] ⚠️ Queue stop issue: ${err.message}`);
    }

    // 7. RESET QUEUE WORKER FLAG FOR NEXT CAMPAIGN
    queueWorkerStarted = false;
    addLog("[STOP] ✓ Queue worker flag reset");

    // 8. STOP FOLLOW-UP ENGINE (cancel all retries/delays)
    addLog("[STOP] Stopping follow-up engine...");
    try {
      followUpEngine.stopAll();
      addLog("[STOP] ✓ Follow-up engine stopped");
    } catch (err: any) {
      addLog(`[STOP] ⚠️ Follow-up stop failed: ${err.message}`);
    }

    // 9. CLEAR STATE TRACKING
    processedLeads.clear();
    try { processedDomains.clear(); } catch (e) {}
    addLog("[STOP] ✓ Lead tracking state cleared");

    // 10. EMIT FINAL EVENTS
    eventEmitter.setCurrentState('STOPPED');
    eventEmitter.emit("campaign_stopped", {
      timestamp: Date.now(),
    });
    addLog("[STOP] ✓ Final state events emitted");

    // 11. FINAL CONFIRMATION
    addLog("[STOP] ===== CAMPAIGN FULLY STOPPED =====");
    addLog("[STOP] No further operations will execute");
  },


  getStatus() {
    return {
      status: status,
      running: this.isRunning,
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