import type { Command } from "../command";
import { researchCommand } from "./research";

/** Every command, in the order help lists them. Add a command with one import and one entry. */
export const COMMANDS: readonly Command[] = [researchCommand];
import { inboxCommand } from "./inbox";
(COMMANDS as Command[]).push(inboxCommand);
import { approveCommand } from "./approve";
(COMMANDS as Command[]).push(approveCommand);
import { rejectCommand } from "./reject";
(COMMANDS as Command[]).push(rejectCommand);
import { releaseCommand } from "./release";
(COMMANDS as Command[]).push(releaseCommand);
import { killSwitchCommand } from "./kill-switch";
(COMMANDS as Command[]).push(killSwitchCommand);
import { accountsCommand } from "./accounts";
(COMMANDS as Command[]).push(accountsCommand);
import { autonomyCommand } from "./autonomy";
(COMMANDS as Command[]).push(autonomyCommand);
import { simulateCommand } from "./simulate";
(COMMANDS as Command[]).push(simulateCommand);
