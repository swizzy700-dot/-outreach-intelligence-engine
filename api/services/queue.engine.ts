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

        // 🧠 get next valid job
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
          }
        } catch (err) {
          if (!this.isRunning) {
            job.status = "pending";
            break;
          }
          job.status = "failed";

          // Retry once after the initial failure.
          if (job.attempts < 2) {
            job.status = "pending";
            job.runAt = Date.now() + 60 * 1000; // retry in 1 min
            // Emit rate limit wait event for dashboard
            if (typeof global !== 'undefined' && (global as any).eventEmitter) {
              (global as any).eventEmitter.emit('rate_limit_wait', {
                jobId: job.id,
                retryIn: 60,
                reason: 'Email retry delay',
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
