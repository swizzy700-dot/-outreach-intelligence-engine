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

        try {
          job.status = "running";
          job.attempts += 1;

          await processor(job);

          job.status = "completed";
        } catch (err) {
          job.status = "failed";

          // 🔁 retry logic (max 3 attempts)
          if (job.attempts < 3) {
            job.status = "pending";
            job.runAt = Date.now() + 60 * 1000; // retry in 1 min
            // Emit rate limit wait event for dashboard
            if (typeof global !== 'undefined' && (global as any).eventEmitter) {
              (global as any).eventEmitter.emit('rate_limit_wait', { 
                jobId: job.id, 
                retryIn: 60, 
                reason: 'Email retry delay' 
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
  }
  
  clear() {
    this.queue = [];
    this.isRunning = false;
  }

  private sleep(ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

export const queueEngine = new QueueEngine();