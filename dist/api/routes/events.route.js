import express from "express";
import { eventStream } from "../services/event.stream";
const router = express.Router();
router.get("/", (_req, res) => {
    res.json({
        events: eventStream.getEvents(),
    });
});
export default router;
