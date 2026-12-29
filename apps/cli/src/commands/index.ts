import { lookSheetsCommand } from "./look-sheets";
import { providersCommand } from "./providers";
import { scoreDemoCommand } from "./score-demo";
import { collectorsCommand } from "./collectors";
import { scheduleCommand } from "./schedule";
import type { Command } from "../command";
import { accountsCommand } from "./accounts";
import { demoWorldCommand } from "./demo-world";
import { alertsCommand } from "./alerts";
import { approveCommand } from "./approve";
import { autonomyCommand } from "./autonomy";
import { brandCommand } from "./brand";
import { inboxCommand } from "./inbox";
import { killSwitchCommand } from "./kill-switch";
import { filmCommand } from "./film";
import { produceCommand } from "./produce";
import { filmProofCommand } from "./film-proof";
import { editCommand } from "./edit";
import { podcastCommand } from "./podcast";
import { shortsCommand } from "./shorts";
import { rejectCommand } from "./reject";
import { releaseCommand } from "./release";
import { reportCommand } from "./report";
import { usageCommand } from "./usage";
import { resultsCommand } from "./results";
import { researchCommand } from "./research";
import { runDayCommand } from "./run-day";
import { reviewCommand, reviewDemoCommand } from "./review";
import { simulateCommand } from "./simulate";
import { sfxSheetCommand } from "./sfx-sheet";

/** Every command, in the order help lists them. Add a command with one import and one entry. */
export const COMMANDS: readonly Command[] = [
  collectorsCommand,
  providersCommand,
  researchCommand,
  runDayCommand,
  scheduleCommand,
  produceCommand,
  filmCommand,
  filmProofCommand,
  editCommand,
  podcastCommand,
  shortsCommand,
  reviewCommand,
  reviewDemoCommand,
  scoreDemoCommand,
  inboxCommand,
  approveCommand,
  rejectCommand,
  releaseCommand,
  killSwitchCommand,
  accountsCommand,
  alertsCommand,
  autonomyCommand,
  brandCommand,
  simulateCommand,
  sfxSheetCommand,
  lookSheetsCommand,
  demoWorldCommand,
  reportCommand,
  usageCommand,
  resultsCommand,
];
