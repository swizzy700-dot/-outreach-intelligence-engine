import { Router } from "express";
import {
  startCampaign,
  stopCampaign,
  getStatus,
  getLogs,
  getEventEmitterState,
  getQueueState,
} from "../controllers/campaign.controller";

export const campaignRoutes = Router();

campaignRoutes.post("/start", startCampaign);
campaignRoutes.post("/stop", stopCampaign);
campaignRoutes.get("/status", getStatus);
campaignRoutes.get("/logs", getLogs);
campaignRoutes.get("/event-emitter-state", getEventEmitterState);
campaignRoutes.get("/queue-state", getQueueState);