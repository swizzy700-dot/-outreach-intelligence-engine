type QueueJob = {
  id: string;
  type: string;
  payload: any;
  runAt: number;
  status?: "pending" | "running" | "completed" | "failed";
  retries?: number;
};

let jobs: QueueJob[] = [];

export const queuePersistence = {
  saveJob(job: QueueJob) {
    jobs.push({
      ...job,
      status: "pending",
      retries: 0,
    });
  },

  getPendingJobs() {
    return jobs.filter((j) => j.status === "pending");
  },

  claimJob(id: string): QueueJob | null {
    const job = jobs.find((j) => j.id === id);

    if (!job) return null;
    if (job.status !== "pending") return null;

    job.status = "running";
    return job;
  },

  markCompleted(id: string) {
    const job = jobs.find((j) => j.id === id);
    if (job) job.status = "completed";
  },

  markFailed(id: string) {
    const job = jobs.find((j) => j.id === id);
    if (job) {
      job.status = "failed";
      job.retries = (job.retries || 0) + 1;
    }
  },

  getAllJobs() {
    return jobs;
  },

  clearAll() {

    jobs = [];

  },

};


