import { Router } from "express";
import {
  startCampaign,
  stopCampaign,
  getStatus,
  getLogs,
} from "../controllers/campaign.controller";

export const campaignRoutes = Router();

campaignRoutes.post("/start", startCampaign);
campaignRoutes.post("/stop", stopCampaign);
campaignRoutes.get("/status", getStatus);
campaignRoutes.get("/logs", getLogs);