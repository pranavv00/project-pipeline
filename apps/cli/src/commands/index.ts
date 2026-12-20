import { collectorsCommand } from "./collectors";
import type { Command } from "../command";
import { accountsCommand } from "./accounts";
import { approveCommand } from "./approve";
import { autonomyCommand } from "./autonomy";
import { inboxCommand } from "./inbox";
import { killSwitchCommand } from "./kill-switch";
import { produceCommand } from "./produce";
import { rejectCommand } from "./reject";
import { releaseCommand } from "./release";
import { reportCommand } from "./report";
import { researchCommand } from "./research";
import { runDayCommand } from "./run-day";
import { reviewCommand, reviewDemoCommand } from "./review";
import { simulateCommand } from "./simulate";

/** Every command, in the order help lists them. Add a command with one import and one entry. */
export const COMMANDS: readonly Command[] = [
  collectorsCommand,
  researchCommand,
  runDayCommand,
  produceCommand,
  reviewCommand,
  reviewDemoCommand,
  inboxCommand,
  approveCommand,
  rejectCommand,
  releaseCommand,
  killSwitchCommand,
  accountsCommand,
  autonomyCommand,
  simulateCommand,
  reportCommand,
];
