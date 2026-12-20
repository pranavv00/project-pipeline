import type { Command } from "../command";
import { produceCommand } from "./produce";
import { researchCommand } from "./research";
import { reviewCommand, reviewDemoCommand } from "./review";

/** Every command, in the order help lists them. Add a command with one import and one entry. */
export const COMMANDS: readonly Command[] = [
  researchCommand,
  produceCommand,
  reviewCommand,
  reviewDemoCommand,
];
