import type { Redis } from "ioredis";
import type { JobType } from "@/server/queue/definitions";
import type { JobHandler } from "../runner";
import { campaignHandler } from "./campaign";
import { contactSearchHandler, emailCheckHandler } from "./contacts";
import { importHandler } from "./import";
import { outreachWriteHandler } from "./outreach";
import { recalculateHandler } from "./recalculate";
import { researchHandler } from "./research";

/** Every job type and the handler that runs it. */
export const jobHandlers = (redis: Redis): Record<JobType, JobHandler> => ({
  "discovery.campaign": campaignHandler(redis),
  "discovery.import": importHandler,
  "research.company": researchHandler(redis),
  "scoring.recalculate": recalculateHandler,
  "contacts.search": contactSearchHandler(redis),
  "contacts.verify": emailCheckHandler(redis),
  "outreach.write": outreachWriteHandler(redis),
});
