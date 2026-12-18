import { Printer, ScanBarcode, X } from "lucide-react"
import { useEffect, useMemo, useState } from "react"

import { ColumnHeader } from "@/components/column-header"
import { DataTable } from "@/components/data-table"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { CreatableCombobox } from "@/components/ui/creatable-combobox"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { formatWeightWithMeter } from "@/lib/film-calc"
import { formatRollCreatedAt, newRollCreatedAt } from "@/lib/roll-created-at"
import {
  hasSemiConsumeChoice,
  NonNegativeDecimalInput,
  parseNonNegativeDecimal,
} from "@/lib/non-negative-decimal-input"
import { deleteProducedRoll, getAllJobCards, jobCardApiErrorMessage, updateProducedRoll } from "@/lib/job-card-api"
import { getAllOperators } from "@/lib/operator-api"
import { getWastageReasons } from "@/lib/rolls-stock-api"
import { getProducedRollParentGroupKey, includesStringFilterFn } from "@/lib/table-filter-utils"
import { getFloorWorkOrderColumns } from "../floor-work-order-columns"
import {
  isProducedRollLocked,
  PRODUCED_ROLL_DELETE_CONFIRM,
  ProducedRollEditField,
  ProducedRollRowActions,
  producedRollEditDialogClassName,
  producedRollEditInputClassName,
} from "../produced-roll-actions"

type InspectionPanelProps = any

const INSPECTION_SHIFTS = ["A", "B"]

function parseOptionalInt(raw: string): number | undefined {
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  const n = parseInt(trimmed, 10)
  return Number.isNaN(n) ? undefined : n
}

function remainingBalance(inputKg: number | null | undefined, outputRaw: string, wastageRaw = "0"): string {
  const output = parseNonNegativeDecimal(outputRaw)
  if (output == null) return ""
  const wastageKg = parseNonNegativeDecimal(wastageRaw) ?? 0
  return String(Math.max(0, Number(((Number(inputKg) || 0) - output - wastageKg).toFixed(2))))
}

function loadedRollBalance(roll: { balanceWeight?: number | null; balance_weight?: number | null } | null | undefined): number | null {
  const value = roll?.balanceWeight ?? roll?.balance_weight
  if (value == null || Number.isNaN(Number(value)) || Number(value) < 0) return null
  return Number(value)
}

function displayValue(value: unknown) {
  if (value == null || value === "") return "-"
  return String(value)
}

function formatKgLabel(value: number | null | undefined): string {
  if (value == null || Number.isNaN(Number(value))) return ""
  const n = Number(value)
  return `${Number.isInteger(n) ? n : Number(n.toFixed(3))} kg`
}

function trimmedText(value: unknown): string {
  if (value == null) return ""
  return String(value).trim()
}

async function resolvePrintOperatorName(workOrderId: number, roll: any, ...more: unknown[]): Promise<string> {
  const direct = [roll?.operatorName, roll?.operator_name, ...more].map(trimmedText).find(Boolean)
  if (direct) return direct
  let cards: Awaited<ReturnType<typeof getAllJobCards>> = []
  try {
    cards = await getAllJobCards(0, 50, workOrderId, "Printing")
  } catch {
    return ""
  }
  const numbers = trimmedText(roll?.jobCardNumber ?? roll?.job_card_number)
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
  if (numbers.length > 0) {
    const matched = cards.find(
      (card) => numbers.includes(card.jobCardNumber) && trimmedText(card.operatorName)
    )
    if (matched) return trimmedText(matched.operatorName)
  }
  const names = Array.from(new Set(cards.map((card) => trimmedText(card.operatorName)).filter(Boolean)))
  return names.length === 1 ? names[0] : ""
}

function formatRemovePair(
  original: number | null | undefined,
  removed: number | null | undefined
): string {
  const originalNum =
    original == null || Number.isNaN(Number(original)) ? null : Number(original)
  const removedNum =
    removed == null || Number.isNaN(Number(removed)) ? null : Number(removed)
  if (originalNum != null && removedNum != null) return `${originalNum} / ${removedNum}`
  if (originalNum != null) return `${originalNum} / 0`
  if (removedNum != null) return `${removedNum}`
  return ""
}

function formatTotalProduction(rolls: Array<{ netweight?: number | null }>): string {
  const count = rolls.length
  const totalKg = rolls.reduce((sum, row) => sum + (Number(row.netweight) || 0), 0)
  const rounded = Number.isInteger(totalKg) ? totalKg : Number(totalKg.toFixed(3))
  if (count === 0) return ""
  return `${rounded} kg / ${count} roll${count === 1 ? "" : "s"}`
}

export function InspectionPanel(props: InspectionPanelProps) {
  const {
    inspectionSelectedWo,
    inspectionRollsLoading,
    inspectionLoadedRolls,
    inspectionAddRollForm,
    inspectionCreateChildLoading,
    setInspectionCreateChildLoading,
    setInspectionCreateChildMessage,
    getRollsStockById,
    setInspectionAddRollForm,
    inspectionChildRollsLoading,
    inspectionChildRollsFromDb,
    wipInspectionTemplate,
    createPrintJob,
    getPrintJob,
    setPrintingPrintStatus,
    inspectionFormCommittedForRollId,
    addInspectionRoll,
    setInspectionFormCommittedForRollId,
    setInspectionChildRollsFromDb,
    setInspectionRollsRefreshKey,
    inspectionCreateChildMessage,
    floorInspectionBarcode,
    setFloorInspectionBarcode,
    setFloorInspectionBarcodeError,
    floorInspectionBarcodeChecking,
    handleFloorInspectionBarcodeSubmit,
    floorInspectionWipRollsLoading,
    openFloorInspectionWipPicker,
    floorInspectionBarcodeError,
    floorInspectionWipPickerOpen,
    closeFloorInspectionWipPicker,
    floorInspectionWipRollsError,
    floorInspectionWipStockColumns,
    floorInspectionWipRolls,
    applyFloorInspectionFromBarcode,
    inspectionLoading,
    inspectionError,
    inspectionWorkOrders,
    setInspectionSelectedWo,
    unloadFloorLoadedRoll,
    getRollsStockByWorkOrder,
    onSkipWorkOrder,
  } = props

  const [inspectionOperators, setInspectionOperators] = useState<string[]>([])
  const [savedWastageReasons, setSavedWastageReasons] = useState<string[]>([])
  const [inspectionEditRoll, setInspectionEditRoll] = useState<any>(null)
  const [inspectionEditSaving, setInspectionEditSaving] = useState(false)
  const [inspectionEditForm, setInspectionEditForm] = useState({
    size: "",
    micron: "",
    netweight: "",
    wastage: "",
    balanceweight: "",
    wastageReason: "",
    noOfTag: "",
    noOfCuts: "",
    operatorName: "",
    shift: "",
    remark: "",
  })

  useEffect(() => {
    let cancelled = false
    getAllOperators(0, 500)
      .then((ops) => {
        if (cancelled) return
        const names = ops
          .filter((op) => (op.operation ?? "").toLowerCase() === "inspection")
          .map((op) => op.operatorName.trim())
          .filter(Boolean)
        setInspectionOperators(Array.from(new Set(names)))
      })
      .catch(() => {
        if (!cancelled) setInspectionOperators([])
      })
    getWastageReasons()
      .then((reasons) => {
        if (!cancelled) setSavedWastageReasons(reasons)
      })
      .catch(() => {
        if (!cancelled) setSavedWastageReasons([])
      })
    return () => {
      cancelled = true
    }
  }, [])

  const operatorOptions = useMemo(() => inspectionOperators, [inspectionOperators])

  useEffect(() => {
    if (!inspectionAddRollForm) return
    const current = inspectionAddRollForm.operatorName?.trim() ?? ""
    if (current && operatorOptions.includes(current)) return
    const next = operatorOptions[0] ?? ""
    if (current === next) return
    setInspectionAddRollForm((prev: any) => (prev ? { ...prev, operatorName: next } : prev))
  }, [operatorOptions, inspectionAddRollForm?.roll?.id])

  const wastageReasonOptions = useMemo(() => {
    const reasons = [...savedWastageReasons]
    const current = inspectionAddRollForm?.wastageReason?.trim()
    if (current && !reasons.some((r) => r.toLowerCase() === current.toLowerCase())) {
      reasons.push(current)
    }
    const seen = new Set<string>()
    return reasons
      .map((reason) => reason.trim())
      .filter((reason) => {
        const key = reason.toLowerCase()
        if (!reason || seen.has(key)) return false
        seen.add(key)
        return true
      })
      .map((reason) => ({ value: reason, label: reason }))
  }, [savedWastageReasons, inspectionAddRollForm?.wastageReason])

  const floorWorkOrderColumns = useMemo(
    () => getFloorWorkOrderColumns(onSkipWorkOrder ? { onSkip: onSkipWorkOrder } : undefined),
    [onSkipWorkOrder]
  )

  const inspectionProducedTotals = useMemo(() => {
    return inspectionChildRollsFromDb.reduce(
      (acc: { rollCount: number; netWeight: number; wastage: number }, row: any) => {
        acc.rollCount += 1
        acc.netWeight += Number(row.netweight || 0)
        acc.wastage += Number(row.wastage || 0)
        return acc
      },
      { rollCount: 0, netWeight: 0, wastage: 0 }
    )
  }, [inspectionChildRollsFromDb])

  const handleUnloadInspectionRoll = async (jobCardId: number, rollId: number) => {
    try {
      setInspectionCreateChildLoading(true)
      setInspectionCreateChildMessage(null)
      await unloadFloorLoadedRoll(jobCardId, rollId, "inspection")
      setInspectionCreateChildMessage("Loaded roll removed.")
    } catch (err: unknown) {
      const detail =
        (err as { response?: { data?: { detail?: string } }; message?: string })?.response?.data
          ?.detail ||
        (err as { message?: string })?.message ||
        "Could not unload roll."
      setInspectionCreateChildMessage(detail)
    } finally {
      setInspectionCreateChildLoading(false)
    }
  }

  const pollPrintJob = (jobId: number) => {
    setPrintingPrintStatus("printing")
    let pollCount = 0
    const maxPolls = 30
    const pollInterval = setInterval(async () => {
      pollCount++
      try {
        const updatedJob = await getPrintJob(jobId)
        if (updatedJob.status === "done") {
          clearInterval(pollInterval)
          setPrintingPrintStatus("done")
          setTimeout(() => setPrintingPrintStatus("idle"), 3000)
        } else if (updatedJob.status === "failed" || pollCount >= maxPolls) {
          clearInterval(pollInterval)
          setPrintingPrintStatus("idle")
        }
      } catch {
        clearInterval(pollInterval)
        setPrintingPrintStatus("idle")
      }
    }, 1000)
  }

  const handleInspectionProducedRollReprint = async (r: any) => {
    const wo = inspectionSelectedWo
    if (!wo || !wipInspectionTemplate) return
    try {
      setInspectionCreateChildLoading(true)
      const sortedProduced = [...inspectionChildRollsFromDb].sort((a: any, b: any) => {
        const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0
        const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0
        if (aTime !== bTime) return aTime - bTime
        return Number(a.id || 0) - Number(b.id || 0)
      })
      const sequenceIndex = sortedProduced.findIndex((row: any) => row.id === r.id)
      const sequence = sequenceIndex >= 0 ? sequenceIndex + 1 : sortedProduced.length
      const parentId =
        (Array.isArray(r.parentRollIds) && r.parentRollIds[0]) ||
        r.parentRollId ||
        null
      let printParent: any = null
      if (parentId != null) {
        try {
          printParent = await getRollsStockById(parentId)
        } catch {
          printParent = null
        }
      }
      const printedRolls = await getRollsStockByWorkOrder(wo.id, "wip_printed").catch(() => [])
      const listedParent = printedRolls.find((row: any) => row.id === (printParent?.id ?? parentId)) ?? printParent
      const printOperatorName = await resolvePrintOperatorName(wo.id, listedParent)
      const printOutputKg =
        printParent?.netweight != null
          ? Number(printParent.netweight)
          : r.parentNetweight != null
            ? Number(r.parentNetweight)
            : null
      const inspectionOutputKg = r.netweight != null ? Number(r.netweight) : null
      const originalCuts = printParent?.noOfCuts ?? null
      const originalTags = printParent?.noOfTag ?? null
      const printData = {
        workOrder: {
          id: wo.id,
          woNumber: wo.woNumber,
          partyName: wo.partyName,
          partyCode: wo.partyCode,
          itemName: wo.itemName,
          itemCode: wo.itemCode,
          plannedQty: wo.plannedQty,
          producedQty: wo.producedQty,
          status: wo.status,
          priority: wo.priority,
          createdAt: wo.createdAt,
          startedAt: wo.startedAt,
          completedAt: wo.completedAt,
        },
        jobCard: {
          operatorName: r.operatorName ?? "",
          shift: r.shift ?? "",
          printOperator: printOperatorName,
        },
        roll: {
          id: r.id,
          createdAt: formatRollCreatedAt(r.createdAt),
          barcode: r.barcode,
          sequence,
          size: r.size,
          micron: r.micron,
          netweight: r.netweight,
          totalProduction: formatTotalProduction(printedRolls),
          printOutput: formatKgLabel(printOutputKg),
          inspectionOutput: formatKgLabel(inspectionOutputKg),
          removeCut: formatRemovePair(originalCuts, r.noOfCuts),
          removeTag: formatRemovePair(originalTags, r.noOfTag),
          noOfCuts: r.noOfCuts,
          noOfTag: r.noOfTag,
          wastage: formatKgLabel(r.wastage != null ? Number(r.wastage) : null),
          wastageReason: r.wastageReason ?? "",
          operatorName: r.operatorName,
          shift: r.shift,
          remark: r.remark,
          itemName: wo.itemName ?? r.itemName ?? null,
        },
      }
      const job = await createPrintJob({
        name: `Inspection Reprint - ${wo.woNumber} - ${r.barcode || r.id}`,
        template_id: wipInspectionTemplate.id,
        data: printData,
        copies: 1,
      })
      setInspectionCreateChildMessage("Label reprint sent to printer.")
      pollPrintJob(job.id)
    } catch {
      setInspectionCreateChildMessage("Failed to send reprint to printer.")
    } finally {
      setInspectionCreateChildLoading(false)
    }
  }

  const refreshInspectionProducedRolls = () => {
    if (!inspectionSelectedWo) return
    getRollsStockByWorkOrder(inspectionSelectedWo.id, "wip_inspection").then(setInspectionChildRollsFromDb)
    setInspectionRollsRefreshKey((key: number) => key + 1)
  }

  const handleInspectionProducedRollDelete = async (row: any) => {
    if (!window.confirm(PRODUCED_ROLL_DELETE_CONFIRM)) return
    try {
      setInspectionCreateChildLoading(true)
      await deleteProducedRoll(row.id)
      setInspectionCreateChildMessage("Produced roll deleted.")
      if (inspectionEditRoll?.id === row.id) setInspectionEditRoll(null)
      refreshInspectionProducedRolls()
    } catch (error) {
      setInspectionCreateChildMessage(jobCardApiErrorMessage(error, "Failed to delete produced roll."))
    } finally {
      setInspectionCreateChildLoading(false)
    }
  }

  const handleSaveInspectionProducedEdit = async () => {
    const roll = inspectionEditRoll
    if (!roll?.id) return
    const netweight = parseNonNegativeDecimal(inspectionEditForm.netweight)
    const wastage = parseNonNegativeDecimal(inspectionEditForm.wastage)
    try {
      setInspectionEditSaving(true)
      await updateProducedRoll(roll.id, {
        size: parseNonNegativeDecimal(inspectionEditForm.size),
        micron: parseNonNegativeDecimal(inspectionEditForm.micron),
        netweight,
        grossweight: netweight,
        wastage,
        balanceWeight: parseNonNegativeDecimal(inspectionEditForm.balanceweight) ?? 0,
        wastageReason: inspectionEditForm.wastageReason.trim() || null,
        noOfTag: parseOptionalInt(inspectionEditForm.noOfTag) ?? null,
        noOfCuts: parseOptionalInt(inspectionEditForm.noOfCuts) ?? null,
        operatorName: inspectionEditForm.operatorName.trim() || null,
        shift: inspectionEditForm.shift.trim() || null,
        remark: inspectionEditForm.remark.trim() || null,
      })
      setInspectionCreateChildMessage("Produced roll updated.")
      setInspectionEditRoll(null)
      refreshInspectionProducedRolls()
    } catch (error) {
      setInspectionCreateChildMessage(jobCardApiErrorMessage(error, "Failed to update produced roll."))
    } finally {
      setInspectionEditSaving(false)
    }
  }

  const inspectionProducedRollColumns = useMemo(
    () => [
      {
        accessorKey: "size",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Size" column={column} placeholder="Filter size..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-xs">{row.original.size != null ? String(row.original.size) : "-"}</div>
        ),
        filterFn: includesStringFilterFn,
      },
      {
        accessorKey: "micron",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Micron" column={column} placeholder="Filter micron..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-xs">{row.original.micron != null ? String(row.original.micron) : "-"}</div>
        ),
        filterFn: includesStringFilterFn,
      },
      {
        accessorKey: "parentNetweight",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Input weight (kg)" column={column} placeholder="Filter input weight..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-xs">
            {formatWeightWithMeter(row.original.parentNetweight, row.original.parentMeter)}
          </div>
        ),
        filterFn: includesStringFilterFn,
        meta: { mergeRows: true },
      },
      {
        accessorKey: "netweight",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Output weight (kg)" column={column} placeholder="Filter output weight..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-xs">
            {row.original.netweight != null ? `${Number(row.original.netweight).toFixed(2)} kg` : "-"}
          </div>
        ),
        filterFn: includesStringFilterFn,
      },
      {
        accessorKey: "wastage",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Wastage (kg)" column={column} placeholder="Filter wastage..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-xs">
            {row.original.wastage != null ? `${Number(row.original.wastage).toFixed(2)} kg` : "-"}
          </div>
        ),
        filterFn: includesStringFilterFn,
      },
      {
        accessorKey: "balanceWeight",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Balance weight (kg)" column={column} placeholder="Filter balance weight..." />
        ),
        cell: ({ row }: { row: any }) => {
          const value = row.original.parentBalanceWeight ?? row.original.balanceWeight
          return (
            <div className="text-xs">
              {value != null ? `${Number(value).toFixed(2)} kg` : "-"}
            </div>
          )
        },
        filterFn: includesStringFilterFn,
      },
      {
        accessorKey: "wastageReason",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Reason of wastage" column={column} placeholder="Filter reason..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-xs">{displayValue(row.original.wastageReason)}</div>
        ),
        filterFn: includesStringFilterFn,
      },
      {
        accessorKey: "noOfTag",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="No. of tag" column={column} placeholder="Filter tags..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-xs">{displayValue(row.original.noOfTag)}</div>
        ),
        filterFn: includesStringFilterFn,
      },
      {
        accessorKey: "noOfCuts",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="No. of cuts" column={column} placeholder="Filter cuts..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-xs">{displayValue(row.original.noOfCuts)}</div>
        ),
        filterFn: includesStringFilterFn,
      },
      {
        accessorKey: "operatorName",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Operator name" column={column} placeholder="Filter operator..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-xs">{displayValue(row.original.operatorName)}</div>
        ),
        filterFn: includesStringFilterFn,
      },
      {
        accessorKey: "shift",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Shift" column={column} placeholder="Filter shift..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-xs">{displayValue(row.original.shift)}</div>
        ),
        filterFn: includesStringFilterFn,
      },
      {
        accessorKey: "remark",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Remark" column={column} placeholder="Filter remark..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-xs">{displayValue(row.original.remark)}</div>
        ),
        filterFn: includesStringFilterFn,
      },
      {
        id: "actions",
        header: () => <div className="text-left">Actions</div>,
        cell: ({ row }: { row: any }) => (
          <ProducedRollRowActions
            reprintDisabled={!wipInspectionTemplate || inspectionCreateChildLoading}
            mutateDisabled={inspectionCreateChildLoading || isProducedRollLocked(row.original)}
            onReprint={() => handleInspectionProducedRollReprint(row.original)}
            onEdit={() => {
              const roll = row.original
              const balance = roll.parentBalanceWeight ?? roll.balanceWeight
              setInspectionEditForm({
                size: roll.size != null ? String(roll.size) : "",
                micron: roll.micron != null ? String(roll.micron) : "",
                netweight: roll.netweight != null ? String(roll.netweight) : "",
                wastage: roll.wastage != null ? String(roll.wastage) : "",
                balanceweight: balance != null ? String(balance) : "",
                wastageReason: roll.wastageReason ?? "",
                noOfTag: roll.noOfTag != null ? String(roll.noOfTag) : "",
                noOfCuts: roll.noOfCuts != null ? String(roll.noOfCuts) : "",
                operatorName: roll.operatorName ?? "",
                shift: roll.shift ?? "",
                remark: roll.remark ?? "",
              })
              setInspectionEditRoll(roll)
            }}
            onDelete={() => void handleInspectionProducedRollDelete(row.original)}
          />
        ),
      },
    ],
    [wipInspectionTemplate, inspectionCreateChildLoading, inspectionSelectedWo]
  )

  const selectLoadedRoll = async (jobCardNumber: string, jobCardId: number, roll: any, extras?: { operatorName?: string; shift?: string }) => {
    if (inspectionCreateChildLoading) return
    if (inspectionAddRollForm?.roll.id === roll.id) return
    const woItemId = inspectionSelectedWo?.itemId
    if (woItemId == null) {
      setInspectionCreateChildMessage("Work order has no item.")
      return
    }
    const wastage = "0"
    const jobOperator = extras?.operatorName?.trim() ?? ""
    setInspectionAddRollForm({
      jobCardNumber,
      jobCardId,
      roll,
      parent: {
        gradeId: undefined,
        operatorName: roll.operatorName ?? roll.operator_name ?? undefined,
        noOfCuts: roll.noOfCuts ?? roll.no_of_cuts ?? null,
        noOfTag: roll.noOfTag ?? roll.no_of_tag ?? null,
        netweight: roll.netweight != null ? Number(roll.netweight) : null,
      },
      size: roll.size != null ? String(roll.size) : "",
      micron: roll.micron != null ? String(roll.micron) : "",
      netweight: "",
      wastage,
      wastageReason: "",
      noOfTag: "",
      noOfCuts: "",
      operatorName: operatorOptions.includes(jobOperator) ? jobOperator : operatorOptions[0] ?? "",
      shift: extras?.shift ?? "A",
      remark: "",
      balanceweight: loadedRollBalance(roll) != null ? String(loadedRollBalance(roll)) : "",
      semiConsumed: false,
    })
    try {
      const parent = await getRollsStockById(roll.id)
      setInspectionAddRollForm((prev: any) => {
        if (!prev || prev.roll.id !== roll.id) return prev
        return {
          ...prev,
          parent: {
            gradeId: parent.gradeId ?? prev.parent.gradeId,
            operatorName: parent.operatorName ?? prev.parent.operatorName,
            noOfCuts: parent.noOfCuts ?? prev.parent.noOfCuts ?? null,
            noOfTag: parent.noOfTag ?? prev.parent.noOfTag ?? null,
            netweight: parent.netweight != null ? Number(parent.netweight) : prev.parent.netweight,
          },
          balanceweight:
            parent.balanceWeight != null ? String(parent.balanceWeight) : prev.balanceweight,
        }
      })
    } catch {
      setInspectionCreateChildMessage("Failed to load parent roll.")
    }
  }

  const barcodeAndStockPicker = (
    <>
      <div className="space-y-1 max-w-2xl">
        <Label htmlFor="floor-inspection-barcode" className="text-xs text-gray-600 dark:text-gray-400">
          Barcode
        </Label>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[min(100%,18rem)] flex-1">
            <ScanBarcode className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
            <Input
              id="floor-inspection-barcode"
              type="text"
              placeholder="Scan or enter roll barcode"
              value={floorInspectionBarcode}
              onChange={(e) => {
                setFloorInspectionBarcode(e.target.value)
                setFloorInspectionBarcodeError(null)
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  void handleFloorInspectionBarcodeSubmit()
                }
              }}
              disabled={floorInspectionBarcodeChecking}
              className="pl-9"
              autoComplete="off"
              autoFocus
            />
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="whitespace-nowrap"
            disabled={floorInspectionBarcodeChecking || floorInspectionWipRollsLoading}
            onClick={() => void openFloorInspectionWipPicker()}
          >
            Select Stock
          </Button>
        </div>
        {floorInspectionBarcodeError && (
          <p className="text-sm text-red-500">{floorInspectionBarcodeError}</p>
        )}
      </div>
      {floorInspectionWipPickerOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <Card className="w-full max-w-5xl max-h-[90vh] overflow-y-auto">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-4">
              <div>
                <CardTitle>Select WIP Printing roll</CardTitle>
                <CardDescription>
                  Pick a roll to load into inspection (same as scanning its barcode). Only unused WIP Printing rolls from this work order are listed.
                </CardDescription>
              </div>
              <Button variant="ghost" size="sm" onClick={closeFloorInspectionWipPicker} className="h-8 w-8 p-0">
                <X className="h-4 w-4" />
              </Button>
            </CardHeader>
            <CardContent>
              {floorInspectionWipRollsLoading ? (
                <div className="flex items-center justify-center h-64">
                  <div className="text-center">
                    <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-500 mx-auto mb-4" />
                    <p className="text-gray-600 dark:text-gray-400">Loading stock…</p>
                  </div>
                </div>
              ) : (
                <>
                  {floorInspectionWipRollsError && (
                    <p className="text-sm text-red-500 mb-3">{floorInspectionWipRollsError}</p>
                  )}
                  <DataTable
                    key="floor-inspection-wip-picker"
                    columns={floorInspectionWipStockColumns}
                    data={floorInspectionWipRolls}
                    getRowId={(row: any) => String(row.id)}
                    singleRowSelection
                    scrollable
                    scrollHeight="60vh"
                    bulkActions={(selectedRows: any[]) => (
                      <Button
                        size="sm"
                        disabled={floorInspectionBarcodeChecking}
                        onClick={async () => {
                          const selected = selectedRows[0]
                          const barcode = selected?.barcode?.trim()
                          if (!barcode) return
                          await applyFloorInspectionFromBarcode(barcode, { closePicker: true })
                        }}
                      >
                        {floorInspectionBarcodeChecking ? "Loading…" : "Load Selected Roll"}
                      </Button>
                    )}
                  />
                </>
              )}
            </CardContent>
            <CardFooter>
              <div className="w-full flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={closeFloorInspectionWipPicker}>
                  Close
                </Button>
              </div>
            </CardFooter>
          </Card>
        </div>
      )}
    </>
  )

  return (
    <>
  {inspectionSelectedWo ? (
    <div className="space-y-4 mt-4">
      <div>
        <div className="flex flex-col-reverse gap-2">
          <div>
            <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">Loaded roll</h4>
            {inspectionRollsLoading ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">Loading…</p>
            ) : inspectionLoadedRolls.length === 0 ? (
              <div className="space-y-3">
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  No roll currently loaded for this work order.
                </p>
                {barcodeAndStockPicker}
              </div>
            ) : (
              <div className="rounded-md border border-gray-200 dark:border-gray-700 overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50">
                      <th className="text-left py-1.5 px-2 font-medium text-gray-700 dark:text-gray-300">Job card</th>
                      <th className="text-left py-1.5 px-2 font-medium text-gray-700 dark:text-gray-300">Structure</th>
                      <th className="text-left py-1.5 px-2 font-medium text-gray-700 dark:text-gray-300">Size</th>
                      <th className="text-left py-1.5 px-2 font-medium text-gray-700 dark:text-gray-300">Micron</th>
                      <th className="text-left py-1.5 px-2 font-medium text-gray-700 dark:text-gray-300">Input weight (kg)</th>
                      <th className="text-left py-1.5 px-2 font-medium text-gray-700 dark:text-gray-300">Output weight (kg)</th>
                      <th className="text-left py-1.5 px-2 font-medium text-gray-700 dark:text-gray-300">Wastage (kg)</th>
                      <th className="text-left py-1.5 px-2 font-medium text-gray-700 dark:text-gray-300">Balance weight (kg)</th>
                      <th className="text-left py-1.5 px-2 font-medium text-gray-700 dark:text-gray-300">Roll continue</th>
                      <th className="text-left py-1.5 px-2 font-medium text-gray-700 dark:text-gray-300">Reason of wastage</th>
                      <th className="text-left py-1.5 px-2 font-medium text-gray-700 dark:text-gray-300">No. of tag</th>
                      <th className="text-left py-1.5 px-2 font-medium text-gray-700 dark:text-gray-300">No. of cuts</th>
                      <th className="text-left py-1.5 px-2 font-medium text-gray-700 dark:text-gray-300">Operator name</th>
                      <th className="text-left py-1.5 px-2 font-medium text-gray-700 dark:text-gray-300">Shift</th>
                      <th className="text-left py-1.5 px-2 font-medium text-gray-700 dark:text-gray-300">Remark</th>
                      <th className="text-right py-1.5 px-2 font-medium text-gray-700 dark:text-gray-300"> </th>
                    </tr>
                  </thead>
                  <tbody>
                    {inspectionLoadedRolls.map(({ jobCardNumber, jobCardId, roll, operatorName, shift }: any) => {
                      const isSelected = inspectionAddRollForm?.roll.id === roll.id
                      const form = isSelected ? inspectionAddRollForm : null
                      return (
                        <tr
                          key={`${jobCardNumber}-${roll.id}`}
                          className={`border-b border-gray-100 dark:border-gray-700/50 last:border-0 cursor-pointer ${
                            isSelected ? "bg-gray-50 dark:bg-gray-800/40" : ""
                          }`}
                          onClick={() => void selectLoadedRoll(jobCardNumber, jobCardId, roll, { operatorName, shift })}
                        >
                          <td className="py-1.5 px-2 text-gray-900 dark:text-gray-100">{jobCardNumber}</td>
                          <td className="py-1.5 px-2 text-gray-600 dark:text-gray-400">
                            {roll.item_name ?? roll.itemName ?? "—"}
                          </td>
                          <td className="py-1.5 px-2 text-gray-600 dark:text-gray-400">
                            {roll.size != null ? String(roll.size) : "—"}
                          </td>
                          <td className="py-1.5 px-2 text-gray-600 dark:text-gray-400">
                            {roll.micron != null ? String(roll.micron) : "—"}
                          </td>
                          <td className="py-1.5 px-2 text-gray-600 dark:text-gray-400">
                            {formatWeightWithMeter(roll.netweight, roll.meter)}
                          </td>
                          <td className="py-1.5 px-2" onClick={(e) => e.stopPropagation()}>
                            <NonNegativeDecimalInput
                              disabled={!isSelected}
                              value={form ? form.netweight : ""}
                              onValueChange={(netweight) => {
                                setInspectionAddRollForm((prev: any) => {
                                  if (!prev || prev.roll.id !== roll.id) return prev
                                  if (prev.semiConsumed) return { ...prev, netweight }
                                  return {
                                    ...prev,
                                    netweight,
                                    balanceweight: remainingBalance(roll.netweight, netweight, prev.wastage),
                                    semiConsumed: false,
                                  }
                                })
                              }}
                            />
                          </td>
                          <td className="py-1.5 px-2" onClick={(e) => e.stopPropagation()}>
                            <NonNegativeDecimalInput
                              disabled={!isSelected}
                              value={form ? form.wastage : ""}
                              onValueChange={(wastage) => {
                                setInspectionAddRollForm((prev: any) => {
                                  if (!prev || prev.roll.id !== roll.id) return prev
                                  if (prev.semiConsumed) return { ...prev, wastage }
                                  return {
                                    ...prev,
                                    wastage,
                                    balanceweight: remainingBalance(roll.netweight, prev.netweight, wastage),
                                    semiConsumed: false,
                                  }
                                })
                              }}
                            />
                          </td>
                          <td className="py-1.5 px-2" onClick={(e) => e.stopPropagation()}>
                            <NonNegativeDecimalInput
                              disabled={!isSelected || Boolean(form?.semiConsumed)}
                              value={
                                form
                                  ? form.semiConsumed
                                    ? ""
                                    : form.balanceweight
                                  : loadedRollBalance(roll) != null
                                    ? String(loadedRollBalance(roll))
                                    : ""
                              }
                              onValueChange={(nextValue) => {
                                const parsed = parseNonNegativeDecimal(nextValue)
                                setInspectionAddRollForm((prev: any) => {
                                  if (!prev || prev.roll.id !== roll.id) return prev
                                  return {
                                    ...prev,
                                    balanceweight: nextValue,
                                    semiConsumed: parsed != null ? false : prev.semiConsumed,
                                  }
                                })
                              }}
                            />
                          </td>
                          <td className="py-1.5 px-2" onClick={(e) => e.stopPropagation()}>
                            <Checkbox
                              checked={Boolean(form?.semiConsumed)}
                              disabled={!isSelected || inspectionCreateChildLoading}
                              aria-label="Roll continue"
                              title="Keep this roll loaded; do not create a balance roll"
                              onCheckedChange={(checked) => {
                                const isChecked = checked === true
                                setInspectionAddRollForm((prev: any) => {
                                  if (!prev || prev.roll.id !== roll.id) return prev
                                  return {
                                    ...prev,
                                    semiConsumed: isChecked,
                                    balanceweight: isChecked ? "" : prev.balanceweight,
                                  }
                                })
                              }}
                            />
                          </td>
                          <td className="py-1.5 px-2 min-w-[10rem]" onClick={(e) => e.stopPropagation()}>
                            <CreatableCombobox
                              options={wastageReasonOptions}
                              value={form?.wastageReason ? form.wastageReason : null}
                              disabled={!isSelected}
                              allowCreate={false}
                              placeholder="Select"
                              searchPlaceholder="Search reason…"
                              emptyMessage="No reasons found."
                              onValueChange={(selected) =>
                                setInspectionAddRollForm((prev: any) =>
                                  prev && prev.roll.id === roll.id
                                    ? { ...prev, wastageReason: selected ?? "" }
                                    : prev
                                )
                              }
                              className="h-7 w-40 px-1.5 text-xs"
                            />
                          </td>
                          <td className="py-1.5 px-2" onClick={(e) => e.stopPropagation()}>
                            <Input
                              type="number"
                              min={0}
                              step="1"
                              className="h-7 w-16 px-1.5 text-xs"
                              disabled={!isSelected}
                              value={form ? form.noOfTag : ""}
                              onChange={(e) =>
                                setInspectionAddRollForm((prev: any) =>
                                  prev && prev.roll.id === roll.id ? { ...prev, noOfTag: e.target.value } : prev
                                )
                              }
                            />
                          </td>
                          <td className="py-1.5 px-2" onClick={(e) => e.stopPropagation()}>
                            <Input
                              type="number"
                              min={0}
                              step="1"
                              className="h-7 w-16 px-1.5 text-xs"
                              disabled={!isSelected}
                              value={form ? form.noOfCuts : ""}
                              onChange={(e) =>
                                setInspectionAddRollForm((prev: any) =>
                                  prev && prev.roll.id === roll.id ? { ...prev, noOfCuts: e.target.value } : prev
                                )
                              }
                            />
                          </td>
                          <td className="py-1.5 px-2" onClick={(e) => e.stopPropagation()}>
                            <Select
                              value={
                                form?.operatorName && operatorOptions.includes(form.operatorName)
                                  ? form.operatorName
                                  : undefined
                              }
                              disabled={!isSelected}
                              onValueChange={(value) =>
                                setInspectionAddRollForm((prev: any) =>
                                  prev && prev.roll.id === roll.id ? { ...prev, operatorName: value } : prev
                                )
                              }
                            >
                              <SelectTrigger size="sm" className="h-7 w-36 px-1.5 text-xs">
                                <SelectValue placeholder="Select" />
                              </SelectTrigger>
                              <SelectContent>
                                {operatorOptions.map((name) => (
                                  <SelectItem key={name} value={name}>
                                    {name}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </td>
                          <td className="py-1.5 px-2" onClick={(e) => e.stopPropagation()}>
                            <Select
                              value={form?.shift || undefined}
                              disabled={!isSelected}
                              onValueChange={(value) =>
                                setInspectionAddRollForm((prev: any) =>
                                  prev && prev.roll.id === roll.id ? { ...prev, shift: value } : prev
                                )
                              }
                            >
                              <SelectTrigger size="sm" className="h-7 w-16 px-1.5 text-xs">
                                <SelectValue placeholder="Shift" />
                              </SelectTrigger>
                              <SelectContent>
                                {INSPECTION_SHIFTS.map((shiftOption) => (
                                  <SelectItem key={shiftOption} value={shiftOption}>
                                    {shiftOption}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </td>
                          <td className="py-1.5 px-2" onClick={(e) => e.stopPropagation()}>
                            <Input
                              type="text"
                              className="h-7 w-32 px-1.5 text-xs"
                              disabled={!isSelected}
                              value={form ? form.remark : ""}
                              onChange={(e) =>
                                setInspectionAddRollForm((prev: any) =>
                                  prev && prev.roll.id === roll.id ? { ...prev, remark: e.target.value } : prev
                                )
                              }
                            />
                          </td>
                          <td className="py-1.5 px-2 text-right" onClick={(e) => e.stopPropagation()}>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6"
                              title="Remove loaded roll"
                              disabled={inspectionCreateChildLoading}
                              onClick={() => void handleUnloadInspectionRoll(jobCardId, roll.id)}
                            >
                              <X className="h-4 w-4" />
                            </Button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between gap-3 mb-1">
              <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300">Produced rolls</h4>
              {!inspectionChildRollsLoading && (
                <div className="rounded-[2px] border border-zinc-600 overflow-hidden">
                  <table className="w-full text-xs">
                    <tbody>
                      <tr>
                        <td className="py-2 px-3 text-gray-900 dark:text-zinc-300 font-medium bg-sidebar border-r border-zinc-600">
                          Total produced rolls
                        </td>
                        <td className="py-2 px-3 text-gray-900 dark:text-zinc-300 font-semibold border-r border-zinc-600">
                          {inspectionProducedTotals.rollCount}
                        </td>
                        <td className="py-2 px-3 text-gray-900 dark:text-zinc-300 font-medium bg-sidebar border-r border-zinc-600">
                          Total output weight (kg)
                        </td>
                        <td className="py-2 px-3 text-gray-900 dark:text-zinc-300 font-semibold border-r border-zinc-600">
                          {inspectionProducedTotals.netWeight.toFixed(2)} kg
                        </td>
                        <td className="py-2 px-3 text-gray-900 dark:text-zinc-300 font-medium bg-sidebar border-r border-zinc-600">
                          Total wastage (kg)
                        </td>
                        <td className="py-2 px-3 text-gray-900 dark:text-zinc-300 font-semibold">
                          {inspectionProducedTotals.wastage.toFixed(2)} kg
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            {inspectionChildRollsLoading ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">Loading rolls…</p>
            ) : inspectionChildRollsFromDb.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">No produced rolls found for this work order.</p>
            ) : (
              <DataTable
                columns={inspectionProducedRollColumns}
                data={inspectionChildRollsFromDb}
                getRowSpanGroupKey={getProducedRollParentGroupKey}
                scrollable
                scrollHeight="45vh"
                compact
                size="xs"
                showSelectionSummary={false}
              />
            )}
          </div>
        </div>
      </div>
      <div className="mt-4 pt-4 border-t border-gray-200 dark:border-gray-700 flex items-center justify-between gap-4 flex-wrap">
        {!inspectionRollsLoading && inspectionLoadedRolls.length > 0 && (
          <div className="flex gap-2">
            <Button
              type="button"
              variant="default"
              size="sm"
              className="gap-2"
              disabled={
                inspectionCreateChildLoading ||
                !hasSemiConsumeChoice(inspectionAddRollForm?.balanceweight, inspectionAddRollForm?.semiConsumed) ||
                (inspectionAddRollForm != null && inspectionFormCommittedForRollId === inspectionAddRollForm.roll.id)
              }
              onClick={async () => {
                const form = inspectionAddRollForm
                const wo = inspectionSelectedWo
                if (form && wo?.itemId != null) {
                  try {
                    setInspectionCreateChildLoading(true)
                    setInspectionCreateChildMessage(null)
                    const parentIds = inspectionLoadedRolls.map((r: any) => r.roll.id)
                    if (parentIds.length === 0) {
                      setInspectionCreateChildMessage("Load a roll before printing.")
                      return
                    }
                    const semiConsumed = Boolean(form.semiConsumed)
                    const balanceValue = semiConsumed ? null : parseNonNegativeDecimal(form.balanceweight || "")
                    if (!semiConsumed && balanceValue == null) {
                      setInspectionCreateChildMessage("Enter balance weight or tick Roll continue.")
                      return
                    }
                    const outputWeight = parseNonNegativeDecimal(form.netweight || "") ?? undefined
                    const wastageValue = parseNonNegativeDecimal(form.wastage || "") ?? undefined
                    const noOfTagValue = parseOptionalInt(form.noOfTag)
                    const noOfCutsValue = parseOptionalInt(form.noOfCuts)
                    const parentInputKg =
                      form.roll?.netweight != null && form.roll.netweight !== ""
                        ? Number(form.roll.netweight)
                        : null
                    const createdRoll = await addInspectionRoll(form.jobCardId, {
                      itemId: wo.itemId,
                      rollno: "",
                      size: form.size ? parseFloat(form.size) : undefined,
                      micron: form.micron ? parseFloat(form.micron) : undefined,
                      netweight: outputWeight,
                      grossweight: outputWeight,
                      wastage: wastageValue,
                      wastageReason: form.wastageReason.trim() || undefined,
                      noOfTag: noOfTagValue,
                      noOfCuts: noOfCutsValue,
                      operatorName: form.operatorName.trim() || undefined,
                      shift: form.shift.trim() || undefined,
                      remark: form.remark.trim() || undefined,
                      gradeId: form.parent.gradeId,
                      parentRollIds: parentIds,
                      weightAtTime: outputWeight,
                      balanceWeight: semiConsumed ? undefined : (balanceValue ?? undefined),
                      semiConsumed,
                    })
                    const producedSequence = inspectionChildRollsFromDb.length + 1
                    getRollsStockByWorkOrder(wo.id, "wip_inspection").then(setInspectionChildRollsFromDb)
                    if (wipInspectionTemplate) {
                      const printedRolls = await getRollsStockByWorkOrder(wo.id, "wip_printed").catch(
                        () => []
                      )
                      let printSource: any =
                        printedRolls.find((row: any) => row.id === form.roll.id) ?? null
                      if (!printSource && form.roll?.id != null) {
                        try {
                          printSource = await getRollsStockById(form.roll.id)
                        } catch {
                          printSource = null
                        }
                      }
                      const originalCuts =
                        printSource?.noOfCuts ??
                        form.parent?.noOfCuts ??
                        form.roll?.noOfCuts ??
                        form.roll?.no_of_cuts ??
                        null
                      const originalTags =
                        printSource?.noOfTag ??
                        form.parent?.noOfTag ??
                        form.roll?.noOfTag ??
                        form.roll?.no_of_tag ??
                        null
                      const listedPrintRoll =
                        printedRolls.find((row: any) => row.id === form.roll.id) ?? printSource ?? form.roll
                      const printOperatorName = await resolvePrintOperatorName(
                        wo.id,
                        listedPrintRoll,
                        form.parent?.operatorName,
                        form.roll?.operatorName,
                        form.roll?.operator_name
                      )
                      const printData = {
                        workOrder: {
                          id: wo.id,
                          woNumber: wo.woNumber,
                          partyName: wo.partyName,
                          partyCode: wo.partyCode,
                          itemName: wo.itemName,
                          itemCode: wo.itemCode,
                          plannedQty: wo.plannedQty,
                          producedQty: wo.producedQty,
                          status: wo.status,
                          priority: wo.priority,
                          createdAt: wo.createdAt,
                          startedAt: wo.startedAt,
                          completedAt: wo.completedAt,
                        },
                        jobCard: {
                          id: form.jobCardId,
                          jobCardNumber: form.jobCardNumber,
                          operatorName: form.operatorName ?? "",
                          shift: form.shift ?? "",
                          printOperator: printOperatorName,
                        },
                        roll: {
                          id: createdRoll.id,
                          barcode: createdRoll.barcode || "",
                          sequence: producedSequence,
                          createdAt: newRollCreatedAt(),
                          size: form.size ? parseFloat(form.size) : undefined,
                          micron: form.micron ? parseFloat(form.micron) : undefined,
                          netweight: outputWeight,
                          grossweight: outputWeight,
                          totalProduction: formatTotalProduction(printedRolls),
                          printOutput: formatKgLabel(parentInputKg),
                          inspectionOutput: formatKgLabel(outputWeight),
                          removeCut: formatRemovePair(originalCuts, noOfCutsValue),
                          removeTag: formatRemovePair(originalTags, noOfTagValue),
                          noOfCuts: noOfCutsValue,
                          noOfTag: noOfTagValue,
                          wastage: formatKgLabel(wastageValue),
                          wastageReason: form.wastageReason || "",
                          remark: form.remark || "",
                          itemName: wo.itemName ?? null,
                        },
                      }
                      const job = await createPrintJob({
                        name: `Inspection - ${form.jobCardNumber}`,
                        template_id: wipInspectionTemplate.id,
                        data: printData,
                        copies: 1,
                      })
                      pollPrintJob(job.id)
                    }
                    if (semiConsumed) {
                      setInspectionFormCommittedForRollId(null)
                      setInspectionAddRollForm((prev: any) =>
                        prev && prev.roll.id === form.roll.id
                          ? {
                              ...prev,
                              netweight: "",
                              wastage: "0",
                              wastageReason: "",
                              noOfTag: "",
                              noOfCuts: "",
                              remark: "",
                              balanceweight: "",
                              semiConsumed: false,
                            }
                          : prev
                      )
                      setInspectionCreateChildMessage("Inspection roll created. Loaded roll kept on the machine.")
                    } else {
                      setInspectionFormCommittedForRollId(form.roll.id)
                      setInspectionCreateChildMessage(
                        wipInspectionTemplate
                          ? "Roll added and label sent to printer."
                          : "Roll added and movement recorded. No WIP inspection template configured."
                      )
                    }
                    setInspectionRollsRefreshKey((key: number) => key + 1)
                  } catch {
                    setInspectionCreateChildMessage(
                      wipInspectionTemplate
                        ? "Failed to add roll, record movement, or print label."
                        : "Failed to add roll or record movement."
                    )
                  } finally {
                    setInspectionCreateChildLoading(false)
                  }
                }
              }}
            >
              <Printer className="h-4 w-4" />
              Print
            </Button>
          </div>
        )}
        {inspectionCreateChildMessage && (
          <p className="text-xs text-gray-600 dark:text-gray-400">{inspectionCreateChildMessage}</p>
        )}
      </div>
    </div>
  ) : (
    <>
      {inspectionLoading ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">Loading…</p>
      ) : inspectionError ? (
        <p className="text-sm text-red-600 dark:text-red-400">{inspectionError}</p>
      ) : inspectionWorkOrders.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">No work orders found.</p>
      ) : (
        <DataTable
          columns={floorWorkOrderColumns}
          data={inspectionWorkOrders}
          getRowId={(row) => String(row.id)}
          onRowClick={(wo) => setInspectionSelectedWo(wo)}
          scrollable
          scrollHeight="65vh"
          showSelectionSummary={false}
        />
      )}
    </>
  )}
    <Dialog open={Boolean(inspectionEditRoll)} onOpenChange={(open) => { if (!open) setInspectionEditRoll(null) }}>
      <DialogContent className={producedRollEditDialogClassName}>
        <DialogHeader>
          <DialogTitle>Edit produced roll</DialogTitle>
          <DialogDescription>Update inspection output fields and leftover balance weight.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <ProducedRollEditField label="Size">
            <NonNegativeDecimalInput className={producedRollEditInputClassName} value={inspectionEditForm.size} onValueChange={(size) => setInspectionEditForm((prev) => ({ ...prev, size }))} />
          </ProducedRollEditField>
          <ProducedRollEditField label="Micron">
            <NonNegativeDecimalInput className={producedRollEditInputClassName} value={inspectionEditForm.micron} onValueChange={(micron) => setInspectionEditForm((prev) => ({ ...prev, micron }))} />
          </ProducedRollEditField>
          <ProducedRollEditField label="Output weight (kg)">
            <NonNegativeDecimalInput className={producedRollEditInputClassName} value={inspectionEditForm.netweight} onValueChange={(netweight) => setInspectionEditForm((prev) => ({ ...prev, netweight }))} />
          </ProducedRollEditField>
          <ProducedRollEditField label="Wastage (kg)">
            <NonNegativeDecimalInput className={producedRollEditInputClassName} value={inspectionEditForm.wastage} onValueChange={(wastage) => setInspectionEditForm((prev) => ({ ...prev, wastage }))} />
          </ProducedRollEditField>
          <ProducedRollEditField label="Balance weight (kg)">
            <NonNegativeDecimalInput className={producedRollEditInputClassName} value={inspectionEditForm.balanceweight} onValueChange={(balanceweight) => setInspectionEditForm((prev) => ({ ...prev, balanceweight }))} />
          </ProducedRollEditField>
          <ProducedRollEditField label="No. of tag">
            <Input value={inspectionEditForm.noOfTag} onChange={(e) => setInspectionEditForm((prev) => ({ ...prev, noOfTag: e.target.value }))} />
          </ProducedRollEditField>
          <ProducedRollEditField label="No. of cuts">
            <Input value={inspectionEditForm.noOfCuts} onChange={(e) => setInspectionEditForm((prev) => ({ ...prev, noOfCuts: e.target.value }))} />
          </ProducedRollEditField>
          <ProducedRollEditField label="Shift">
            <Select value={inspectionEditForm.shift || undefined} onValueChange={(shift) => setInspectionEditForm((prev) => ({ ...prev, shift }))}>
              <SelectTrigger><SelectValue placeholder="Shift" /></SelectTrigger>
              <SelectContent>
                {INSPECTION_SHIFTS.map((shift) => (
                  <SelectItem key={shift} value={shift}>{shift}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </ProducedRollEditField>
          <ProducedRollEditField label="Operator name" className="col-span-2">
            <Input value={inspectionEditForm.operatorName} onChange={(e) => setInspectionEditForm((prev) => ({ ...prev, operatorName: e.target.value }))} />
          </ProducedRollEditField>
          <ProducedRollEditField label="Reason of wastage" className="col-span-2">
            <Input value={inspectionEditForm.wastageReason} onChange={(e) => setInspectionEditForm((prev) => ({ ...prev, wastageReason: e.target.value }))} />
          </ProducedRollEditField>
          <ProducedRollEditField label="Remark" className="col-span-2">
            <Input value={inspectionEditForm.remark} onChange={(e) => setInspectionEditForm((prev) => ({ ...prev, remark: e.target.value }))} />
          </ProducedRollEditField>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setInspectionEditRoll(null)}>Cancel</Button>
          <Button type="button" disabled={inspectionEditSaving} onClick={() => void handleSaveInspectionProducedEdit()}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  )
}
