import { eventStream } from "./event.stream";
export type QueueJob = {
  id: string;
  type: "SEND_EMAIL" | "FOLLOW_UP";
  payload: any;
  runAt: number; // timestamp
  status: "pending" | "running" | "completed" | "failed";
  attempts: number;
};

class QueueEngine {
  private queue: QueueJob[] = [];
  private isRunning = false;
  private currentSleepTimer: NodeJS.Timeout | null = null;

  // 📦 ADD JOB
  addJob(job: Omit<QueueJob, "status" | "attempts">) {
    this.queue.push({
      ...job,
      status: "pending",
      attempts: 0,
    });
  }

  // 📊 GET QUEUE STATE
  getQueue() {
    return this.queue;
  }

  // 📊 GET RUNTIME STATE
  getState() {
    return {
      isRunning: this.isRunning,
      totalJobs: this.queue.length,
      pendingJobs: this.queue.filter(j => j.status === "pending").length,
      runningJobs: this.queue.filter(j => j.status === "running").length,
      completedJobs: this.queue.filter(j => j.status === "completed").length,
      failedJobs: this.queue.filter(j => j.status === "failed").length,
    };
  }

  // ⚙️ START WORKER
  startWorker(processor: (job: QueueJob) => Promise<void>) {
    if (this.isRunning) return;
    this.isRunning = true;

    const loop = async () => {
      while (this.isRunning) {
        const now = Date.now();

        const job = this.queue
          .filter(j => j.status === "pending" && j.runAt <= now)
          .sort((a, b) => a.runAt - b.runAt)[0];

        if (!job) {
          await this.sleep(1000);
          continue;
        }

        if (!this.isRunning) break;

        try {
          job.status = "running";
          job.attempts += 1;

          await processor(job);

          if (this.isRunning) {
            job.status = "completed";

            // ✅ FIX: EMIT SUCCESS EVENT
          eventStream.emit("EMAIL_SENT", "Email sent successfully", {
  id: job.id,
  type: "EMAIL_SENT",
  data: {
    email: job.payload?.to,
    website: job.payload?.website,
    messageId: job.payload?.messageId ?? null,
    quality_score: job.payload?.quality_score ?? null,
  },
  timestamp: Date.now(),
});
          }
        } catch (err) {
          if (!this.isRunning) {
            job.status = "pending";
            break;
          }

          job.status = "failed";

          
          eventStream.emit("EMAIL_FAILED", "Email failed", {
  id: job.id,
  type: "EMAIL_FAILED",
  data: {
    email: job.payload?.to,
    website: job.payload?.website,
    error: (err as any)?.message || "Unknown error",
  },
  timestamp: Date.now(),
});

          // 🔁 retry logic (max 3 attempts)
          if (job.attempts < 3) {
            job.status = "pending";
            job.runAt = Date.now() + 60 * 1000;

            if (typeof global !== "undefined" && (global as any).eventEmitter) {
              (global as any).eventEmitter.emit("rate_limit_wait", {
                jobId: job.id,
                retryIn: 60,
                reason: "Email retry delay",
              });
            }
          }
        }
      }
    };

    loop();
  }

  stop() {
    this.isRunning = false;
    if (this.currentSleepTimer) {
      clearTimeout(this.currentSleepTimer);
      this.currentSleepTimer = null;
    }
  }

  clear() {
    this.queue = [];
    this.isRunning = false;
    if (this.currentSleepTimer) {
      clearTimeout(this.currentSleepTimer);
      this.currentSleepTimer = null;
    }
  }

  private sleep(ms: number) {
    return new Promise<void>((resolve) => {
      if (!this.isRunning) {
        return resolve();
      }

      this.currentSleepTimer = setTimeout(() => {
        this.currentSleepTimer = null;
        resolve();
      }, ms);
    });
  }
}

export const queueEngine = new QueueEngine();