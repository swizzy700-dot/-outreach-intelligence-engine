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

  markRunning(id: string) {
    const job = jobs.find((j) => j.id === id);
    if (job) job.status = "running";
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
};