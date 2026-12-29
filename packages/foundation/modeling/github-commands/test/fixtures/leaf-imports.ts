import { CommandNeutralizer } from "@beep/github-commands/CommandNeutralizer"
import { AnnotationProperties, WorkflowCommand } from "@beep/github-commands/WorkflowCommand"

export const neutralized: string = CommandNeutralizer.text("::error::x")
export const rendered: string = WorkflowCommand.error("e", AnnotationProperties.make({ startLine: 1 }))
