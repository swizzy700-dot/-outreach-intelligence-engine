import { Router } from "express";
import { metricsEngine } from "../services/metrics.engine";
export const metricsRoute = Router();
metricsRoute.get("/", (_req, res) => {
    res.json(metricsEngine.getMetrics());
});
