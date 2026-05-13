let jobs = [];
export const queuePersistence = {
    saveJob(job) {
        jobs.push({
            ...job,
            status: "pending",
            retries: 0,
        });
    },
    getPendingJobs() {
        return jobs.filter((j) => j.status === "pending");
    },
    markRunning(id) {
        const job = jobs.find((j) => j.id === id);
        if (job)
            job.status = "running";
    },
    markCompleted(id) {
        const job = jobs.find((j) => j.id === id);
        if (job)
            job.status = "completed";
    },
    markFailed(id) {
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
