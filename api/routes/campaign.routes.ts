import { Router } from "express";
import {
  startCampaign,
  stopCampaign,
  startEngine,
  pauseEngine,
  resumeEngine,
  stopEngine,
  getStatus,
  getLogs,
  getEventEmitterState,
  getQueueState,
} from "../controllers/campaign.controller";

export const campaignRoutes = Router();

campaignRoutes.post("/engine/start", startEngine);
campaignRoutes.post("/engine/pause", pauseEngine);
campaignRoutes.post("/engine/resume", resumeEngine);
campaignRoutes.post("/engine/stop", stopEngine);
campaignRoutes.post("/start", startCampaign);
campaignRoutes.post("/stop", stopCampaign);
campaignRoutes.get("/status", getStatus);
campaignRoutes.get("/logs", getLogs);
campaignRoutes.get("/event-emitter-state", getEventEmitterState);
campaignRoutes.get("/queue-state", getQueueState);