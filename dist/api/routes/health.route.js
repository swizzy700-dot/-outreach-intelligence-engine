import express from "express";
import { systemHealth } from "../services/system.health";
const router = express.Router();
router.get("/", (_req, res) => {
    res.json(systemHealth.check());
});
export default router;
