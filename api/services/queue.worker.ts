import { queuePersistence } from "./queue.persistence";
import { retryEngine } from "./retry.engine";
import { sendEmail } from "./email.sender";

let workerInterval: NodeJS.Timeout | null = null;

export async function startQueueWorker() {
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
        queuePersistence.markRunning(job.id);

        if (job.type === "SEND_EMAIL") {
          await sendEmail(job.payload);
        }

        queuePersistence.markCompleted(job.id);

      } catch (err) {
        queuePersistence.markFailed(job.id);

        if (
          retryEngine.shouldRetry(job.retries || 0)
        ) {
          job.runAt =
            Date.now() +
            retryEngine.getDelay(job.retries || 0);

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