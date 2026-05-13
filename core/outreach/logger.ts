import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

type OutreachStatus = "sent" | "failed" | "queued";

interface OutreachLogEntry {
  url: string;
  email: string;
  timestamp: string;
  status: OutreachStatus;
  score: number;
  provider: string;
  messageId: string | null;
  reason?: string;
}

const DEFAULT_OUTREACH_LOG_PATH = resolve("logs", "outreach.log");

async function logOutreachActivity(
  entry: OutreachLogEntry,
  logFilePath = DEFAULT_OUTREACH_LOG_PATH,
): Promise<void> {
  await mkdir(dirname(logFilePath), { recursive: true });
  await writeFile(logFilePath, `${JSON.stringify(entry)}\n`, { flag: "a" });
}

async function hasSuccessfulOutreachLog(
  email: string,
  url: string,
  logFilePath = DEFAULT_OUTREACH_LOG_PATH,
): Promise<boolean> {
  try {
    const contents = await readFile(logFilePath, "utf8");
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedUrl = url.trim().toLowerCase();

    return contents
      .split("\n")
      .filter(Boolean)
      .some((line: string) => {
        try {
          const entry = JSON.parse(line) as OutreachLogEntry;

          return (
            entry.status === "sent" &&
            entry.email.trim().toLowerCase() === normalizedEmail &&
            entry.url.trim().toLowerCase() === normalizedUrl
          );
        } catch {
          return false;
        }
      });
  } catch {
    return false;
  }
}

export { DEFAULT_OUTREACH_LOG_PATH, logOutreachActivity, hasSuccessfulOutreachLog };
