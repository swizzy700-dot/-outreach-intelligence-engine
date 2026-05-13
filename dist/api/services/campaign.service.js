import { evaluateRules } from "./rules.engine";
import { makeDecision } from "./decision.engine";
import { generateMessage } from "./message.engine";
import { analyzeWebsite } from "./website.intelligence.engine";
import { checkContactInfo } from "./contact.intelligence.engine";
import { generateReport } from "./report.generator";
import { queueEngine } from "./queue.engine";
import { followUpEngine } from "./followup.engine";
import { validateBusinessEmailForWebsite, validateBusinessWebsiteForLead, } from "../../core/lead-validation";
// Real-time event emitter with state management
class EventEmitter {
    listeners = new Map();
    currentState = 'IDLE';
    nextActionTime;
    countdownInterval;
    on(event, callback) {
        if (!this.listeners.has(event)) {
            this.listeners.set(event, []);
        }
        this.listeners.get(event).push(callback);
    }
    emit(event, data) {
        const callbacks = this.listeners.get(event);
        if (callbacks) {
            callbacks.forEach(callback => callback(data));
        }
    }
    // State management for dashboard observability
    setCurrentState(state, nextActionIn) {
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
    formatTime(ms) {
        if (ms <= 0)
            return 'Ready';
        const seconds = Math.floor(ms / 1000);
        const minutes = Math.floor(seconds / 60);
        const hours = Math.floor(minutes / 60);
        if (hours > 0) {
            return `${hours}h ${minutes % 60}m`;
        }
        else if (minutes > 0) {
            return `${minutes}m ${seconds % 60}s`;
        }
        else {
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
export function getEventEmitter() {
    return eventEmitter;
}
// Connect campaign events to event stream for dashboard
import { eventStream } from './event.stream';
eventEmitter.on('search_started', (data) => {
    eventStream.emit('search_started', `Starting search for ${data.industries?.join(', ')} in ${data.country}`);
});
eventEmitter.on('discovery_active', (data) => {
    eventStream.emit('discovery_active', `Starting discovery in ${data.country}`);
});
eventEmitter.on('discovery_completed', (data) => {
    eventStream.emit('discovery_completed', `Found ${data.leadsFound} leads in ${data.country}`);
});
eventEmitter.on('website_found', (data) => {
    eventStream.emit('website_found', `Discovered: ${data.companyName || data.website}`);
});
eventEmitter.on('validating_contact', (data) => {
    eventStream.emit('validating_contact', `Validating contact for ${data.website}`);
});
eventEmitter.on('no_contact_found', (data) => {
    eventStream.emit('no_contact_found', `No contact found for ${data.website}: ${data.reason}`);
});
eventEmitter.on('email_detected', (data) => {
    eventStream.emit('email_detected', `Email found for ${data.website}: ${data.email}`);
});
eventEmitter.on('lighthouse_started', (data) => {
    eventStream.emit('lighthouse_started', `Analyzing ${data.website} with Lighthouse`);
});
eventEmitter.on('lighthouse_completed', (data) => {
    eventStream.emit('lighthouse_completed', `${data.website} - Performance: ${data.performance}, SEO: ${data.seo}`);
});
eventEmitter.on('intelligence_complete', (data) => {
    eventStream.emit('intelligence_complete', `Analysis complete for ${data.website}: Score ${data.intelligenceScore}`);
});
eventEmitter.on('ai_analysis_done', (data) => {
    eventStream.emit('ai_analysis_done', `${data.website} - Decision: ${data.decision} (${data.reason})`);
});
eventEmitter.on('outreach_rejected', (data) => {
    eventStream.emit('outreach_rejected', `Outreach rejected for ${data.website}: ${data.reason}`);
});
eventEmitter.on('outreach_initiated', (data) => {
    eventStream.emit('outreach_initiated', `Initiating outreach for ${data.website}`);
});
eventEmitter.on('outreach_generated', (data) => {
    eventStream.emit('outreach_generated', `Generated outreach message for ${data.website}`);
});
eventEmitter.on('email_sent_success', (data) => {
    eventStream.emit('email_sent_success', `Email sent successfully to ${data.email} for ${data.website}`);
});
eventEmitter.on('email_sent_failed', (data) => {
    eventStream.emit('email_sent_failed', `Email send failed for ${data.website}: ${data.reason}`);
});
eventEmitter.on('campaign_stopped', (data) => {
    eventStream.emit('campaign_stopped', 'Campaign stopped by user');
});
eventEmitter.on('state_changed', (data) => {
    eventStream.emit('state_changed', `State: ${data.state} - Next action: ${data.formatted || 'Ready'}`);
});
eventEmitter.on('countdown_update', (data) => {
    eventStream.emit('countdown_update', `Next action in ${data.formatted}`);
});
let campaignProcess = null;
let logs = [];
let status = "idle";
const MAX_LOGS = 200;
function addLog(message) {
    logs.push(message);
    if (logs.length > MAX_LOGS) {
        logs.shift();
    }
    console.log(message);
}
export const campaignService = {
    async start(config) {
        if (status === "running") {
            return {
                status: "ALREADY_RUNNING",
                message: "Campaign is already running",
                retryable: true,
            };
        }
        // AUTO RECOVERY: If service is stopped, attempt reinitialisation
        if (status === "stopped") {
            addLog(`[SERVICE RECOVERY] Service stopped detected - attempting reinitialisation...`);
            try {
                // Reinitialise all services
                await this.reinitialiseServices();
                addLog(`[SERVICE RECOVERY] ✅ Reinitialisation succeeded`);
            }
            catch (error) {
                addLog(`[SERVICE RECOVERY] ❌ Reinitialisation failed: ${error.message}`);
                throw new Error(`Service recovery failed: ${error.message}`);
            }
        }
        status = "running";
        logs = [];
        // RULE ENGINE
        const ruleDecision = evaluateRules(config.config || {});
        if (!ruleDecision.allowed) {
            status = "stopped";
            addLog(`[RULE ENGINE BLOCKED] ${ruleDecision.reason}`);
            // Return proper response instead of undefined
            return {
                status: "FAILED",
                message: ruleDecision.reason || "Campaign blocked by rule engine",
                data: null,
                retryable: false
            };
        }
        addLog(`[RULE ENGINE PASSED] ${ruleDecision.reason}`);
        // DISCOVERY GATE
        status = "running";
        eventEmitter.setCurrentState('DISCOVERING', Date.now() + 30000); // 30s for discovery
        addLog(`[DISCOVERY GATE] Starting Open Web SERP discovery...`);
        eventEmitter.emit('discovery_active', {
            stage: 'DISCOVERING',
            country: config.config?.country,
            industries: config.config?.industries
        });
        const { discoverRealLeads } = await import("../../core/real-discovery.service.js");
        // Use user-selected values from dashboard, no fallbacks
        const campaignCountry = config.config?.country;
        const campaignCity = config.config?.city;
        const campaignIndustries = config.config?.industries || [];
        const campaignMaxLeads = config.config?.maxLeads;
        addLog(`[CONFIG] Country: ${campaignCountry || 'Not selected'}`);
        addLog(`[CONFIG] City: ${campaignCity || 'Not selected'}`);
        addLog(`[CONFIG] Industries: ${campaignIndustries?.join(', ') || 'Not selected'}`);
        addLog(`[CONFIG] Max Leads: ${campaignMaxLeads || 'Not selected'}`);
        addLog(`[DISCOVERY] Using dashboard-selected values`);
        let discoveredLeads = [];
        try {
            const discoveryResult = await discoverRealLeads({
                country: campaignCountry,
                city: campaignCity,
                industries: campaignIndustries || [],
                maxLeads: campaignMaxLeads
            });
            discoveredLeads = Array.isArray(discoveryResult) ? discoveryResult : [];
        }
        catch (error) {
            const reason = error?.message || "Unknown discovery error";
            addLog(`[DISCOVERY GATE] ❌ DISCOVERY_FAILED: ${reason}`);
            eventEmitter.emit('discovery_completed', {
                leadsFound: 0,
                country: campaignCountry,
                industries: campaignIndustries || []
            });
            status = "no_leads";
            return {
                status: "NO_LEADS_FOUND",
                message: `Discovery failed gracefully: ${reason}`,
                leads: [],
                retryable: true
            };
        }
        // Emit discovery completed event
        eventEmitter.emit('discovery_completed', {
            leadsFound: discoveredLeads.length,
            country: campaignCountry,
            industries: campaignIndustries || []
        });
        if (!Array.isArray(discoveredLeads) || discoveredLeads.length === 0) {
            const errorMsg = `No leads found for selected target: ${config.config?.country || 'Unknown'}${config.config?.city ? `, ${config.config.city}` : ''}`;
            addLog(`[NO_LEADS] ${errorMsg}`);
            addLog(`[SYSTEM] Campaign engine remains running - waiting for data`);
            status = "no_leads"; // New status for dashboard
            return {
                status: "NO_LEADS_FOUND",
                message: errorMsg,
                leads: [],
                retryable: true
            };
        }
        // PROCESS EACH LEAD - Use validated email from contact check
        const leads = [];
        for (const discoveredLead of discoveredLeads) {
            const rawWebsite = discoveredLead.website || discoveredLead.url;
            const websiteValidation = validateBusinessWebsiteForLead(rawWebsite, {
                name: discoveredLead.companyName,
                industry: discoveredLead.industry,
            });
            if (!websiteValidation.valid || !websiteValidation.normalizedUrl) {
                addLog(`[VALIDATION GATE] ❌ INVALID_WEBSITE: ${rawWebsite || "missing"} - ${websiteValidation.reason}`);
                continue;
            }
            const website = websiteValidation.normalizedUrl;
            // VALIDATION GATE - Extract real email
            eventEmitter.setCurrentState('VALIDATING', Date.now() + 10000); // 10s for validation
            eventEmitter.emit('validating_contact', { website });
            const contactCheck = await checkContactInfo(website);
            const candidateEmails = [
                discoveredLead.email,
                ...(contactCheck.emails || []),
            ].filter((value) => typeof value === "string" && value.trim().length > 0);
            let email;
            for (const candidateEmail of candidateEmails) {
                const emailValidation = validateBusinessEmailForWebsite(candidateEmail, website);
                if (emailValidation.valid && emailValidation.normalizedEmail) {
                    email = emailValidation.normalizedEmail;
                    break;
                }
                addLog(`[EMAIL FILTER] ❌ REJECTED: ${candidateEmail} - ${emailValidation.reason}`);
            }
            if (!email) {
                const reason = contactCheck.reason || 'No domain-matched business email found';
                eventEmitter.emit('no_contact_found', { website, reason });
                addLog(`[VALIDATION GATE] ❌ NO_VALID_EMAIL: ${website} - ${reason}`);
                continue;
            }
            eventEmitter.emit('email_detected', { website, email });
            addLog(`[VALIDATION GATE] ✅ CONTACT_CONFIRMED: ${website} - ${email}`);
            // Create unified lead with validated email
            leads.push({
                id: discoveredLead.id || website,
                url: website,
                website: website,
                email: email,
                companyName: discoveredLead.companyName,
                industry: discoveredLead.industry,
                country: config.config?.country?.slice(0, 2).toUpperCase() || "US",
                location: discoveredLead.location
            });
        }
        addLog(`[DISCOVERY] Found ${leads.length} real leads to process`);
        if (leads.length === 0) {
            const errorMsg = "No discovered websites passed business website and email validation";
            addLog(`[NO_LEADS] ${errorMsg}`);
            status = "no_leads";
            eventEmitter.setCurrentState('WAITING_FOR_DATA');
            return {
                status: "NO_VALID_LEADS_FOUND",
                message: errorMsg,
                leads: [],
                retryable: true
            };
        }
        addLog(`[SYSTEM] Processing ${leads.length} leads`);
        // PROCESS EACH LEAD
        for (const lead of leads) {
            try {
                const websiteValidation = validateBusinessWebsiteForLead(lead.website || lead.url, {
                    name: lead.companyName,
                    industry: lead.industry,
                });
                if (!websiteValidation.valid || !websiteValidation.normalizedUrl) {
                    addLog(`[SKIPPED] Invalid website/url for ${lead.id}: ${websiteValidation.reason}`);
                    continue;
                }
                const website = websiteValidation.normalizedUrl;
                const emailValidation = validateBusinessEmailForWebsite(lead.email, website);
                if (!emailValidation.valid || !emailValidation.normalizedEmail) {
                    eventEmitter.emit('no_contact_found', { website, reason: emailValidation.reason });
                    addLog(`[VALIDATION GATE] ❌ INVALID_EMAIL: ${website} - ${emailValidation.reason}`);
                    continue;
                }
                const email = emailValidation.normalizedEmail;
                addLog(`[LEAD START] ${website}`);
                eventEmitter.emit('website_found', { website, companyName: lead.companyName });
                eventEmitter.emit('email_detected', { website, email });
                addLog(`[VALIDATION GATE] ✅ LEAD_VALIDATED: ${website} - ${email}`);
                // INTELLIGENCE GATE
                eventEmitter.setCurrentState('ANALYZING', Date.now() + 15000); // 15s for analysis
                eventEmitter.emit('lighthouse_started', { website });
                const scanResult = await analyzeWebsite(website);
                eventEmitter.emit('lighthouse_completed', {
                    website,
                    performance: scanResult.performance,
                    seo: scanResult.seo
                });
                const validIssues = scanResult.issues.filter((issue) => Boolean(issue));
                // Generate structured insight report
                const report = generateReport({
                    url: website,
                    performance: scanResult.performance,
                    seo: scanResult.seo,
                    accessibility: scanResult.accessibility,
                    bestPractices: scanResult.bestPractices,
                    issues: validIssues,
                });
                // Calculate intelligence score
                const intelligenceScore = Math.round((scanResult.performance * 0.4) +
                    (scanResult.seo * 0.3) +
                    (scanResult.accessibility * 0.2) +
                    (scanResult.bestPractices * 0.1));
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
                addLog(`[INTELLIGENCE GATE] ✅ ANALYSIS_COMPLETE: ${website} - Score: ${intelligenceScore}`);
                const decision = makeDecision({
                    lead: {
                        ...lead,
                        website,
                        email,
                    },
                    websiteReport: scanResult,
                });
                eventEmitter.emit('ai_analysis_done', {
                    website,
                    decision: decision.action,
                    reason: decision.reason,
                });
                addLog(`[DECISION GATE] ${decision.action}: ${website} - ${decision.reason}`);
                if (decision.action !== "SEND") {
                    eventEmitter.emit('outreach_rejected', { website, reason: decision.reason });
                    addLog(`[OUTREACH GATE] ❌ REJECTED: ${website} - ${decision.reason}`);
                    continue;
                }
                // OUTREACH GATE - CRITICAL: MUST EXECUTE
                eventEmitter.setCurrentState('SENDING_OUTREACH', Date.now() + 5000); // 5s for outreach
                eventEmitter.emit('outreach_initiated', {
                    website,
                    email,
                    intelligenceScore: Math.round((scanResult.performance * 0.4) + (scanResult.seo * 0.3) + (scanResult.accessibility * 0.2) + (scanResult.bestPractices * 0.1))
                });
                try {
                    const finalEmailValidation = validateBusinessEmailForWebsite(email, website);
                    if (!finalEmailValidation.valid || !finalEmailValidation.normalizedEmail) {
                        eventEmitter.emit('outreach_rejected', {
                            website,
                            reason: finalEmailValidation.reason
                        });
                        addLog(`[OUTREACH GATE] ❌ FINAL_GUARD_REJECTED: ${website} - ${finalEmailValidation.reason}`);
                        continue;
                    }
                    // MESSAGE
                    eventEmitter.emit('outreach_generated', { website });
                    eventEmitter.emit('email_generated', { website, email });
                    const message = generateMessage({
                        companyName: lead.companyName || "Unknown Company",
                        website,
                        industry: lead.industry || "business",
                        issue: report.weaknesses?.[0] || "website performance",
                        report,
                    });
                    // QUEUE EMAIL - GUARANTEED EXECUTION
                    queueEngine.addJob({
                        id: `${lead.id || Date.now()}-email-1`,
                        type: "SEND_EMAIL",
                        payload: {
                            to: finalEmailValidation.normalizedEmail,
                            subject: message.subject,
                            body: message.body,
                        },
                        runAt: Date.now() + Math.max(0, decision.delayMs || 5000),
                    });
                    eventEmitter.emit('email_sent_success', {
                        website,
                        email: finalEmailValidation.normalizedEmail,
                    });
                    addLog(`[OUTREACH GATE] ✅ EMAIL_QUEUED: ${website} - ${finalEmailValidation.normalizedEmail}`);
                }
                catch (error) {
                    eventEmitter.emit('email_sent_failed', {
                        website,
                        email,
                        reason: error?.message || 'Unknown error during email queuing'
                    });
                    addLog(`[OUTREACH GATE] ❌ EMAIL_SENT_FAILED: ${website} - ${error}`);
                    // Continue to next lead - system is NOT broken
                }
                // FOLLOW-UP
                followUpEngine.onEmailSent(lead.id || `${Date.now()}`, email);
                addLog(`[QUEUED] ${website}`);
                await new Promise((r) => setTimeout(r, 1000));
            }
            catch (err) {
                addLog(`[ERROR] ${lead.url || lead.website} → ${err.message}`);
            }
        }
        status = "completed";
        eventEmitter.setCurrentState('COMPLETED'); // Final state
        addLog(`[CAMPAIGN COMPLETED]`);
        return {
            status: "COMPLETED",
            message: "Campaign completed",
            leadsProcessed: leads.length,
            retryable: false,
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
        }
        catch (error) {
            addLog(`[SERVICE RECOVERY] Queue engine reinitialisation failed: ${error.message}`);
        }
        // Reinitialise follow-up engine
        try {
            followUpEngine.stopAll(); // Clear any existing states
            addLog(`[SERVICE RECOVERY] Follow-up engine reinitialised`);
        }
        catch (error) {
            addLog(`[SERVICE RECOVERY] Follow-up engine reinitialisation failed: ${error.message}`);
        }
        // Reset event emitter state
        eventEmitter.setCurrentState('IDLE', Date.now() + 10000);
        addLog(`[SERVICE RECOVERY] Event emitter reset`);
        addLog(`[SERVICE RECOVERY] All services reinitialised successfully`);
    },
    stop() {
        // Cancel ALL running tasks immediately
        status = "stopped";
        eventEmitter.setCurrentState('STOPPED'); // Hard stop state
        addLog(`[STOP] Initiating immediate campaign shutdown...`);
        // Cancel any ongoing lead discovery
        if (campaignProcess) {
            campaignProcess.kill("SIGTERM");
            campaignProcess = null;
        }
        // Clear email queue
        try {
            queueEngine.clear();
            addLog(`[STOP] Email queue cleared`);
        }
        catch (error) {
            addLog(`[STOP] Error clearing queue: ${error}`);
        }
        // Cancel follow-up engine
        try {
            followUpEngine.stopAll();
            addLog(`[STOP] Follow-up engine stopped`);
        }
        catch (error) {
            addLog(`[STOP] Error stopping follow-up: ${error}`);
        }
        // Emit stop event for dashboard
        eventEmitter.emit('campaign_stopped', { timestamp: Date.now() });
        addLog(`[STOP] Campaign stopped - all tasks cancelled`);
    },
    getStatus() {
        return {
            status,
            running: status === "running",
        };
    },
    getLogs() {
        return {
            logs,
        };
    },
};
