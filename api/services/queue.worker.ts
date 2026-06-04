import { queuePersistence } from "./queue.persistence";
import { retryEngine } from "./retry.engine";
import { sendEmail } from "./email.sender";
import { getEventEmitter } from "../services/campaign.service";
import { eventStream } from "./event.stream";

const eventEmitter = getEventEmitter();

let workerInterval: NodeJS.Timeout | null = null;
const LEGACY_WORKER_DISABLED = true;

export async function startQueueWorker() {
  // Legacy worker path is disabled because the active email dispatch pipeline
  // is handled by queueEngine in campaign.service.ts. This prevents duplicate
  // execution, duplicate queued entries, and conflicting event emission.
  if (LEGACY_WORKER_DISABLED) {
    console.log("[QUEUE WORKER] Legacy worker disabled; using active queueEngine pipeline instead.");
    return;
  }

  // Guard: prevent multiple workers
  if (workerInterval !== null) {
    console.log("[QUEUE WORKER] Worker already running, skipping duplicate start");
    return;
  }

  workerInterval = setInterval(async () => {
    const jobs = queuePersistence.getPendingJobs();

    for (const job of jobs) {
      if (Date.now() < job.runAt) continue;

      try {
        const lockedJob = queuePersistence.claimJob(job.id);
        if (!lockedJob) continue;

        if (job.type === "SEND_EMAIL") {
          const key = job.payload?.url || job.payload?.website;

          if (!key) {
            console.log("[QUEUE WORKER] Missing lead URL, skipping");
            continue;
          }

          const normalized = key
            .replace(/^https?:\/\//, "")
            .replace(/^www\./, "")
            .toLowerCase();

          if ((global as any).__sentLeads?.has(normalized)) {
            console.log(`[QUEUE WORKER] Duplicate blocked: ${normalized}`);
            queuePersistence.markCompleted(job.id);
            continue;
          }

          if (!(global as any).__sentLeads) {
            (global as any).__sentLeads = new Set();
          }

          (global as any).__sentLeads.add(normalized);

          await sendEmail(job.payload);

        eventStream.emit(
  "EMAIL_DISPATCHED",
  "Email dispatched successfully",
  {
    website: job.payload.website || job.payload.url,
    email: job.payload.to,
    status: "sent",
    score: job.payload.quality_score,
    jobId: job.id,
    timestamp: Date.now(),
  }
);
          queuePersistence.markCompleted(job.id);
        }
      } catch (err) {
        queuePersistence.markFailed(job.id);

        if (retryEngine.shouldRetry(job.retries || 0)) {
          job.runAt =
            Date.now() + retryEngine.getDelay(job.retries || 0);

          job.status = "pending";
        }
      }
    }
  }, 5000);

  console.log("[QUEUE WORKER] Worker started");
}

export function stopQueueWorker() {
  if (workerInterval !== null) {
    clearInterval(workerInterval);
    workerInterval = null;
    console.log("[QUEUE WORKER] Worker stopped");
  }
}