export type FloorSkipOperation = "Inspection" | "ECL" | "Lamination" | "Slitting"

export const SKIPPABLE_OPERATIONS: FloorSkipOperation[] = [
  "Inspection",
  "ECL",
  "Lamination",
  "Slitting",
]

const PREVIOUS_OPERATION: Record<FloorSkipOperation, "Printing" | FloorSkipOperation> = {
  Inspection: "Printing",
  ECL: "Inspection",
  Lamination: "ECL",
  Slitting: "Lamination",
}

const STAGE_AFTER: Record<"Printing" | "Inspection" | "ECL" | "Lamination", string> = {
  Printing: "wip_printed",
  Inspection: "wip_inspection",
  ECL: "wip_ecl",
  Lamination: "wip_lamination",
}

export function normalizeRollStage(stage: string | null | undefined): string {
  return (stage ?? "").toLowerCase().replace(/-/g, "_")
}

export function normalizeSkippedOperations(raw: string[] | null | undefined): string[] {
  if (!raw) return []
  return raw.filter(Boolean)
}

export function isOperationSkipped(
  skipped: string[] | null | undefined,
  operation: FloorSkipOperation
): boolean {
  return normalizeSkippedOperations(skipped).includes(operation)
}

/** WIP stage the department may load, walking back through skipped operations. */
export function allowedWipStagesForDept(
  operation: FloorSkipOperation,
  skipped: string[] | null | undefined
): string[] {
  const skippedSet = new Set(normalizeSkippedOperations(skipped))
  let previous: "Printing" | FloorSkipOperation = PREVIOUS_OPERATION[operation]
  while (previous !== "Printing" && skippedSet.has(previous)) {
    previous = PREVIOUS_OPERATION[previous as FloorSkipOperation] ?? "Printing"
  }
  return [STAGE_AFTER[previous as keyof typeof STAGE_AFTER]]
}

export function isAllowedWipStage(
  stage: string | null | undefined,
  allowed: string[]
): boolean {
  return allowed.includes(normalizeRollStage(stage))
}

const OPERATIONS_BEFORE_SLITTING = [
  { operation: "Printing", stage: "wip_printed" },
  { operation: "Inspection", stage: "wip_inspection" },
  { operation: "ECL", stage: "wip_ecl" },
  { operation: "Lamination", stage: "wip_lamination" },
] as const

/** Stage a roll must already be in before it can be selected for Slitting.
 *  Slitting must be on the routing (empty routing means every operation
 *  applies) and must not be skipped. Each later step that is on the routing
 *  must be skipped or already complete, so the roll sits at the output of
 *  the last required step before Slitting.
 */
export function slittingParentStage(
  skipped: string[] | null | undefined,
  routing: { operation: string }[] | null | undefined
): string | null {
  const routingNames = (routing ?? []).map((step) => step.operation).filter(Boolean)
  const skippedSet = new Set(normalizeSkippedOperations(skipped))
  const required = (operation: string) => {
    if (skippedSet.has(operation)) return false
    if (routingNames.length > 0 && !routingNames.includes(operation)) return false
    return true
  }
  if (!required("Slitting")) return null
  for (let index = OPERATIONS_BEFORE_SLITTING.length - 1; index >= 0; index -= 1) {
    const step = OPERATIONS_BEFORE_SLITTING[index]
    if (required(step.operation)) return step.stage
  }
  return null
}

export function wipStageLabel(stage: string | null | undefined): string {
  const s = normalizeRollStage(stage)
  if (s === "wip_printed") return "WIP Printing"
  if (s === "wip_inspection") return "WIP Inspection"
  if (s === "wip_ecl") return "WIP ECL"
  if (s === "wip_lamination") return "WIP Lamination"
  return stage || "—"
}
