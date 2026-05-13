import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
const DEFAULT_OUTREACH_LOG_PATH = resolve("logs", "outreach.log");
async function logOutreachActivity(entry, logFilePath = DEFAULT_OUTREACH_LOG_PATH) {
    await mkdir(dirname(logFilePath), { recursive: true });
    await writeFile(logFilePath, `${JSON.stringify(entry)}\n`, { flag: "a" });
}
async function hasSuccessfulOutreachLog(email, url, logFilePath = DEFAULT_OUTREACH_LOG_PATH) {
    try {
        const contents = await readFile(logFilePath, "utf8");
        const normalizedEmail = email.trim().toLowerCase();
        const normalizedUrl = url.trim().toLowerCase();
        return contents
            .split("\n")
            .filter(Boolean)
            .some((line) => {
            try {
                const entry = JSON.parse(line);
                return (entry.status === "sent" &&
                    entry.email.trim().toLowerCase() === normalizedEmail &&
                    entry.url.trim().toLowerCase() === normalizedUrl);
            }
            catch {
                return false;
            }
        });
    }
    catch {
        return false;
    }
}
export { DEFAULT_OUTREACH_LOG_PATH, logOutreachActivity, hasSuccessfulOutreachLog };
