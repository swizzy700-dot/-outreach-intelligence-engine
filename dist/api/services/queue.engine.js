class QueueEngine {
    queue = [];
    isRunning = false;
    // 📦 ADD JOB
    addJob(job) {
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
    startWorker(processor) {
        if (this.isRunning)
            return;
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
                }
                catch (err) {
                    job.status = "failed";
                    // 🔁 retry logic (max 3 attempts)
                    if (job.attempts < 3) {
                        job.status = "pending";
                        job.runAt = Date.now() + 60 * 1000; // retry in 1 min
                        // Emit rate limit wait event for dashboard
                        if (typeof global !== 'undefined' && global.eventEmitter) {
                            global.eventEmitter.emit('rate_limit_wait', {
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
    sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}
export const queueEngine = new QueueEngine();
