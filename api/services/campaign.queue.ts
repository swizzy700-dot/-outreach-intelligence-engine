type CampaignJob = {
  id: string;
  payload: any;
  status: "queued" | "running" | "done";
};

class CampaignQueue {
  private queue: CampaignJob[] = [];
  private running = false;

  addJob(payload: any) {
    const job: CampaignJob = {
      id: Date.now().toString(),
      payload,
      status: "queued",
    };

    this.queue.push(job);
    this.processQueue();

    return job;
  }

  private async processQueue() {
    if (this.running) return;

    const job = this.queue.find(j => j.status === "queued");
    if (!job) return;

    this.running = true;
    job.status = "running";

    try {
      console.log("🚀 Running campaign:", job.payload);

      // simulate real work (replace later with real outreach logic)
      await new Promise(resolve => setTimeout(resolve, 2000));

      job.status = "done";
      console.log("✅ Campaign completed:", job.id);

    } catch (err) {
      console.error("❌ Campaign failed:", err);
    }

    this.running = false;

    // process next job automatically
    this.processQueue();
  }

  getJobs() {
    return this.queue;
  }
}

export const campaignQueue = new CampaignQueue();