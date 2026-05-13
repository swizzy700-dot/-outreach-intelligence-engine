import { hasSuccessfulOutreachLog, logOutreachActivity, } from "./logger";
import { createMailer } from "./mailer";
import { createOutreachRateLimiter, } from "./rateLimiter";
import { validateBusinessEmailForWebsite } from "../lead-validation";
const MINIMUM_CONTACT_SCORE = 40;
async function executeOutreach(input, options = {}) {
    const mailer = options.mailer ?? createMailer(options.provider ?? "gmail");
    const timestamp = new Date().toISOString();
    const email = input.contact.email ?? "";
    const url = input.contact.url;
    const logFilePath = options.logFilePath;
    if (!isValidEmailForWebsite(email, url)) {
        return finalizeOutreachResult({
            email,
            status: "failed",
            timestamp,
            provider: mailer.provider,
            messageId: null,
        }, input, mailer, "invalid email", logFilePath);
    }
    if (!options.overrideLowScore && input.leadScore.score < MINIMUM_CONTACT_SCORE) {
        return finalizeOutreachResult({
            email,
            status: "failed",
            timestamp,
            provider: mailer.provider,
            messageId: null,
        }, input, mailer, "lead score below contact threshold", logFilePath);
    }
    if (options.preventDuplicates !== false &&
        (await hasSuccessfulOutreachLog(email, url, logFilePath))) {
        return finalizeOutreachResult({
            email,
            status: "queued",
            timestamp,
            provider: mailer.provider,
            messageId: null,
        }, input, mailer, "duplicate send prevented", logFilePath);
    }
    if (options.queueOnly) {
        return finalizeOutreachResult({
            email,
            status: "queued",
            timestamp,
            provider: mailer.provider,
            messageId: null,
        }, input, mailer, "queued without sending", logFilePath);
    }
    const rateLimiter = createOutreachRateLimiter(options.rateLimit);
    return sendWithControls(input, mailer, rateLimiter, logFilePath);
}
async function executeOutreachBatch(inputs, options = {}) {
    const mailer = options.mailer ?? createMailer(options.provider ?? "gmail");
    const rateLimiter = createOutreachRateLimiter(options.rateLimit);
    const batchSize = Math.max(1, options.batchSize ?? inputs.length);
    const results = [];
    const seenBatchKeys = new Set();
    for (let startIndex = 0; startIndex < inputs.length; startIndex += batchSize) {
        const batch = inputs.slice(startIndex, startIndex + batchSize);
        for (const input of batch) {
            const email = input.contact.email ?? "";
            const batchKey = `${input.contact.url.trim().toLowerCase()}:${email
                .trim()
                .toLowerCase()}`;
            if (seenBatchKeys.has(batchKey)) {
                results.push(await finalizeOutreachResult({
                    email,
                    status: "queued",
                    timestamp: new Date().toISOString(),
                    provider: mailer.provider,
                    messageId: null,
                }, input, mailer, "duplicate send prevented within batch", options.logFilePath));
                continue;
            }
            seenBatchKeys.add(batchKey);
            results.push(await executeOutreachWithSharedControls(input, options, mailer, rateLimiter));
        }
    }
    return results;
}
async function executeOutreachWithSharedControls(input, options, mailer, rateLimiter) {
    const timestamp = new Date().toISOString();
    const email = input.contact.email ?? "";
    if (!isValidEmailForWebsite(email, input.contact.url)) {
        return finalizeOutreachResult({
            email,
            status: "failed",
            timestamp,
            provider: mailer.provider,
            messageId: null,
        }, input, mailer, "invalid email", options.logFilePath);
    }
    if (!options.overrideLowScore && input.leadScore.score < MINIMUM_CONTACT_SCORE) {
        return finalizeOutreachResult({
            email,
            status: "failed",
            timestamp,
            provider: mailer.provider,
            messageId: null,
        }, input, mailer, "lead score below contact threshold", options.logFilePath);
    }
    if (options.preventDuplicates !== false &&
        (await hasSuccessfulOutreachLog(email, input.contact.url, options.logFilePath))) {
        return finalizeOutreachResult({
            email,
            status: "queued",
            timestamp,
            provider: mailer.provider,
            messageId: null,
        }, input, mailer, "duplicate send prevented", options.logFilePath);
    }
    if (options.queueOnly) {
        return finalizeOutreachResult({
            email,
            status: "queued",
            timestamp,
            provider: mailer.provider,
            messageId: null,
        }, input, mailer, "queued without sending", options.logFilePath);
    }
    return sendWithControls(input, mailer, rateLimiter, options.logFilePath);
}
async function sendWithControls(input, mailer, rateLimiter, logFilePath) {
    const email = input.contact.email ?? "";
    try {
        await rateLimiter.waitForTurn();
        const sendResult = await mailer.send({
            to: email,
            subject: input.message.subject,
            body: input.message.body,
        });
        return finalizeOutreachResult({
            email,
            status: "sent",
            timestamp: new Date().toISOString(),
            provider: mailer.provider,
            messageId: sendResult.messageId,
        }, input, mailer, undefined, logFilePath);
    }
    catch (error) {
        return finalizeOutreachResult({
            email,
            status: "failed",
            timestamp: new Date().toISOString(),
            provider: mailer.provider,
            messageId: null,
        }, input, mailer, error instanceof Error ? error.message : "unknown send failure", logFilePath);
    }
}
async function finalizeOutreachResult(result, input, mailer, reason, logFilePath) {
    await logOutreachActivity({
        url: input.contact.url,
        email: result.email,
        timestamp: result.timestamp,
        status: result.status,
        score: input.leadScore.score,
        provider: mailer.provider,
        messageId: result.messageId,
        ...(reason ? { reason } : {}),
    }, logFilePath);
    return result;
}
function isValidEmailForWebsite(email, websiteUrl) {
    return validateBusinessEmailForWebsite(email, websiteUrl).valid;
}
export { executeOutreach, executeOutreachBatch };
