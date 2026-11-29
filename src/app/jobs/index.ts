import { setInterval, setTimeout } from "timers";
import config from "../config";
import { runTrialReminder } from "./trialReminder";

const FIRST_RUN_DELAY_MS = 30_000;
const INTERVAL_MS = 60 * 60 * 1000;

const jobs: { name: string; run: () => Promise<unknown> }[] = [
  { name: "trialReminder", run: () => runTrialReminder() },
];

const runAll = async () => {
  for (const job of jobs) {
    try {
      const result = await job.run();
      console.log(`[jobs] ${job.name} finished`, result);
    } catch (error: unknown) {
      console.error(
        `[jobs] ${job.name} failed:`,
        error instanceof Error ? error.message : error
      );
    }
  }
};

// Runs every job 30 s after boot, then hourly. Disabled with JOBS_ENABLED=false.
export const startJobs = () => {
  if (!config.jobsEnabled) return;
  setTimeout(() => void runAll(), FIRST_RUN_DELAY_MS).unref();
  setInterval(() => void runAll(), INTERVAL_MS).unref();
};
