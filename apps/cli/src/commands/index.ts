import type { Command } from "../command";
import { researchCommand } from "./research";

/** Every command, in the order help lists them. Add a command with one import and one entry. */
export const COMMANDS: readonly Command[] = [researchCommand];
import { reviewCommand, reviewDemoCommand } from "./review";
(COMMANDS as Command[]).push(reviewCommand, reviewDemoCommand);
