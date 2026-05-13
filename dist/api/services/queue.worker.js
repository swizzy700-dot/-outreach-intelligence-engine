import { queuePersistence } from "./queue.persistence";
import { retryEngine } from "./retry.engine";
import { sendEmail } from "./email.sender";
export async function startQueueWorker() {
    setInterval(async () => {
        const jobs = queuePersistence.getPendingJobs();
        for (const job of jobs) {
            if (Date.now() < job.runAt)
                continue;
            try {
                queuePersistence.markRunning(job.id);
                if (job.type === "SEND_EMAIL") {
                    await sendEmail(job.payload);
                }
                queuePersistence.markCompleted(job.id);
            }
            catch (err) {
                queuePersistence.markFailed(job.id);
                if (retryEngine.shouldRetry(job.retries || 0)) {
                    job.runAt =
                        Date.now() +
                            retryEngine.getDelay(job.retries || 0);
                    job.status = "pending";
                }
            }
        }
    }, 5000);
}
