import { CommandNeutralizer } from "@beep/github-commands"
import { $GithubCommandsId } from "@beep/github-commands/internal/GithubCommandsId"

export const rejected = [CommandNeutralizer, $GithubCommandsId]
