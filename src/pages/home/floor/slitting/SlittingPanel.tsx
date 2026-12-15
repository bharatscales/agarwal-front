import { Printer, ScanBarcode, X } from "lucide-react"
import { useEffect, useMemo, useState } from "react"

import { ColumnHeader } from "@/components/column-header"
import { DataTable } from "@/components/data-table"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { formatWeightWithMeter } from "@/lib/film-calc"
import { formatRollCreatedAt, newRollCreatedAt } from "@/lib/roll-created-at"
import { deleteProducedRoll, jobCardApiErrorMessage, updateProducedRoll } from "@/lib/job-card-api"
import { getAllMachines } from "@/lib/machine-api"
import { NonNegativeDecimalInput, parseNonNegativeDecimal } from "@/lib/non-negative-decimal-input"
import { getAllOperators } from "@/lib/operator-api"
import { includesStringFilterFn } from "@/lib/table-filter-utils"
import { getFloorWorkOrderColumns } from "../floor-work-order-columns"
import {
  isProducedRollLocked,
  PRODUCED_ROLL_DELETE_CONFIRM,
  ProducedRollEditField,
  ProducedRollRowActions,
  producedRollEditDialogClassName,
  producedRollEditInputClassName,
} from "../produced-roll-actions"

type SlittingPanelProps = any

const SLITTING_SHIFTS = ["A", "B"] as const

function slittingWasteTotal(source: {
  laminationWastage?: unknown
  slitterWastage?: unknown
  trimWastage?: unknown
  eclWastage?: unknown
  printedWastage?: unknown
} | null | undefined) {
  if (!source) return 0
  const part = (value: unknown) => {
    if (typeof value === "number") return value > 0 ? value : 0
    return parseNonNegativeDecimal(String(value ?? "")) ?? 0
  }
  return (
    part(source.laminationWastage) +
    part(source.slitterWastage) +
    part(source.trimWastage) +
    part(source.eclWastage) +
    part(source.printedWastage)
  )
}

function slittingOutputKg(inputWeight: number, wasteKg: number, balance: string) {
  const leftover = parseNonNegativeDecimal(balance || "") ?? 0
  return Math.round((inputWeight - wasteKg - leftover) * 100) / 100
}

function producedInputWeight(roll: any) {
  const parentNet = Number(roll?.parentNetweight)
  if (parentNet > 0) return parentNet
  return (
    (Number(roll?.netweight) || 0) +
    slittingWasteTotal(roll) +
    (Number(roll?.parentBalanceWeight ?? roll?.balanceWeight) || 0)
  )
}

function fieldText(value: unknown) {
  return value != null && value !== "" ? String(value) : ""
}

function stageLabel(stage: string | null | undefined) {
  const s = (stage ?? "").toLowerCase()
  if (s === "wip_printed" || s === "wip-printing") return "WIP Printing"
  if (s === "wip_inspection" || s === "wip-inspection") return "WIP Inspection"
  if (s === "wip_ecl" || s === "wip-ecl") return "WIP ECL"
  if (s === "wip_lamination" || s === "wip-lamination") return "WIP Lamination"
  if (s === "finished_goods" || s === "finished-goods") return "Finished goods"
  return stage || "—"
}

function displayValue(value: unknown) {
  if (value == null || value === "") return "-"
  return String(value)
}

function displayKg(value: unknown) {
  if (value == null || value === "") return "-"
  const n = Number(value)
  return Number.isNaN(n) ? "-" : `${n.toFixed(2)} kg`
}

export function SlittingPanel(props: SlittingPanelProps) {
  const {
    slittingSelectedWo,
    slittingRollsLoading,
    slittingLoadedRolls,
    slittingAddRollForm,
    setSlittingAddRollForm,
    slittingCreateChildLoading,
    setSlittingCreateChildLoading,
    setSlittingCreateChildMessage,
    slittingChildRollsLoading,
    slittingChildRollsFromDb,
    wipPrintingTemplate,
    createPrintJob,
    getPrintJob,
    setPrintingPrintStatus,
    consumeSlittingRoll,
    slittingCreateChildMessage,
    floorSlittingBarcode,
    setFloorSlittingBarcode,
    setFloorSlittingBarcodeError,
    floorSlittingBarcodeChecking,
    handleFloorSlittingBarcodeSubmit,
    floorSlittingParentRollsLoading,
    openFloorSlittingParentPicker,
    floorSlittingBarcodeError,
    floorSlittingParentPickerOpen,
    closeFloorSlittingParentPicker,
    floorSlittingParentRollsError,
    floorSlittingParentStockColumns,
    floorSlittingParentRolls,
    applyFloorSlittingFromBarcode,
    slittingLoading,
    slittingError,
    slittingWorkOrders,
    setSlittingSelectedWo,
    unloadFloorLoadedRoll,
    onSkipWorkOrder,
    setSlittingRollsRefreshKey,
  } = props

  const floorWorkOrderColumns = useMemo(
    () => getFloorWorkOrderColumns(onSkipWorkOrder ? { onSkip: onSkipWorkOrder } : undefined),
    [onSkipWorkOrder]
  )
  const parent = slittingLoadedRolls[0] ?? null
  const [slittingOperators, setSlittingOperators] = useState<string[]>([])
  const [slittingMachines, setSlittingMachines] = useState<
    Array<{ id: number; machineName: string; machineCode: string }>
  >([])
  const [slittingEditRoll, setSlittingEditRoll] = useState<any>(null)
  const [slittingEditSaving, setSlittingEditSaving] = useState(false)
  const [slittingEditForm, setSlittingEditForm] = useState({
    trimWastage: "",
    laminationWastage: "",
    slitterWastage: "",
    eclWastage: "",
    printedWastage: "",
    balanceweight: "",
    operatorName: "",
    shift: "",
    size: "",
    gsm: "",
    mcSpeed: "",
    noOfRolls: "",
    meter: "",
  })

  useEffect(() => {
    let cancelled = false
    Promise.all([getAllOperators(0, 500), getAllMachines(0, 500)])
      .then(([ops, machines]) => {
        if (cancelled) return
        const names = ops
          .filter((op) => (op.operation ?? "").toLowerCase() === "slitting")
          .map((op) => op.operatorName.trim())
          .filter(Boolean)
        setSlittingOperators(Array.from(new Set(names)))
        setSlittingMachines(
          machines
            .filter((machine) => (machine.operation ?? "").toLowerCase() === "slitting")
            .map((machine) => ({
              id: machine.id,
              machineName: machine.machineName,
              machineCode: machine.machineCode,
            }))
        )
      })
      .catch(() => {
        if (!cancelled) {
          setSlittingOperators([])
          setSlittingMachines([])
        }
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!slittingAddRollForm) return
    const current = slittingAddRollForm.operatorName?.trim() ?? ""
    if (current && slittingOperators.includes(current)) return
    const next = slittingOperators[0] ?? ""
    if (current === next) return
    setSlittingAddRollForm((prev: any) => (prev ? { ...prev, operatorName: next } : prev))
  }, [slittingOperators, slittingAddRollForm?.roll?.id, setSlittingAddRollForm])

  useEffect(() => {
    if (!slittingAddRollForm) return
    if (slittingAddRollForm.shift) return
    setSlittingAddRollForm((prev: any) => (prev ? { ...prev, shift: "A" } : prev))
  }, [slittingAddRollForm?.roll?.id, slittingAddRollForm?.shift, setSlittingAddRollForm])

  useEffect(() => {
    if (!slittingAddRollForm || slittingMachines.length === 0) return
    const current = String(slittingAddRollForm.machineId || "")
    if (current && slittingMachines.some((machine) => String(machine.id) === current)) return
    setSlittingAddRollForm((prev: any) =>
      prev ? { ...prev, machineId: String(slittingMachines[0].id) } : prev
    )
  }, [slittingMachines, slittingAddRollForm?.roll?.id, setSlittingAddRollForm])

  const slittingProducedTotals = useMemo(() => {
    const rollCount = slittingChildRollsFromDb.length
    const totalWastage = slittingChildRollsFromDb.reduce(
      (sum: number, r: any) => sum + slittingWasteTotal(r),
      0
    )
    return { rollCount, totalWastage }
  }, [slittingChildRollsFromDb])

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

  const refreshSlittingProducedRolls = () => {
    setSlittingRollsRefreshKey?.((key: number) => key + 1)
  }

  const handleUnloadSlittingRoll = async (jobCardId: number, rollId: number) => {
    try {
      setSlittingCreateChildLoading(true)
      setSlittingCreateChildMessage(null)
      await unloadFloorLoadedRoll(jobCardId, rollId, "slitting")
      setSlittingCreateChildMessage("Loaded roll removed.")
    } catch (err: unknown) {
      const detail =
        (err as { response?: { data?: { detail?: string } }; message?: string })?.response?.data
          ?.detail ||
        (err as { message?: string })?.message ||
        "Could not unload roll."
      setSlittingCreateChildMessage(detail)
    } finally {
      setSlittingCreateChildLoading(false)
    }
  }

  const handleSlittingProducedRollReprint = async (r: any) => {
    const wo = slittingSelectedWo
    if (!wo || !wipPrintingTemplate) return
    try {
      setSlittingCreateChildLoading(true)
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
        roll: {
          id: r.id,
          createdAt: formatRollCreatedAt(r.createdAt),
          barcode: r.barcode,
          size: r.size,
          jobRepeat: r.jobRepeat,
          micron: r.micron,
          netweight: r.netweight,
          wastage: r.trimWastage,
          trimWastage: r.trimWastage,
          coilRewinding: r.coilRewinding,
          slitDirection: r.slitDirection,
          coreSize: r.coreSize,
          coilDia: r.coilDia,
          itemName: wo.itemName ?? r.itemName ?? null,
        },
      }
      const job = await createPrintJob({
        name: `Slitting Reprint - ${wo.woNumber} - ${r.barcode || r.id}`,
        template_id: wipPrintingTemplate.id,
        data: printData,
        copies: 1,
      })
      setSlittingCreateChildMessage("Label reprint sent to printer.")
      pollPrintJob(job.id)
    } catch {
      setSlittingCreateChildMessage("Failed to send reprint to printer.")
    } finally {
      setSlittingCreateChildLoading(false)
    }
  }

  const handleSlittingProducedRollDelete = async (r: any) => {
    if (!window.confirm(PRODUCED_ROLL_DELETE_CONFIRM)) return
    try {
      setSlittingCreateChildLoading(true)
      await deleteProducedRoll(r.id)
      setSlittingCreateChildMessage("Produced roll deleted.")
      if (slittingEditRoll?.id === r.id) setSlittingEditRoll(null)
      refreshSlittingProducedRolls()
    } catch (error) {
      setSlittingCreateChildMessage(jobCardApiErrorMessage(error, "Failed to delete produced roll."))
    } finally {
      setSlittingCreateChildLoading(false)
    }
  }

  const slittingProducedRollColumns = useMemo(
    () => [
      {
        accessorKey: "barcode",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Barcode" column={column} placeholder="Filter barcode..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="font-mono text-xs">{displayValue(row.original.barcode)}</div>
        ),
        filterFn: includesStringFilterFn,
      },
      {
        accessorKey: "netweight",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Output" column={column} placeholder="Filter output..." />
        ),
        cell: ({ row }: { row: any }) => <div className="text-xs">{displayKg(row.original.netweight)}</div>,
        filterFn: includesStringFilterFn,
      },
      {
        accessorKey: "trimWastage",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Wastage" column={column} placeholder="Filter wastage..." />
        ),
        cell: ({ row }: { row: any }) => <div className="text-xs">{displayKg(slittingWasteTotal(row.original))}</div>,
        filterFn: includesStringFilterFn,
      },
      {
        id: "balance",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Balance" column={column} placeholder="Filter balance..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-xs">
            {displayKg(row.original.parentBalanceWeight ?? row.original.balanceWeight)}
          </div>
        ),
        filterFn: includesStringFilterFn,
      },
      {
        accessorKey: "operatorName",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Operator" column={column} placeholder="Filter operator..." />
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
        cell: ({ row }: { row: any }) => <div className="text-xs">{displayValue(row.original.shift)}</div>,
        filterFn: includesStringFilterFn,
      },
      {
        id: "actions",
        header: () => <div className="text-left">Actions</div>,
        cell: ({ row }: { row: any }) => (
          <ProducedRollRowActions
            reprintDisabled={!wipPrintingTemplate || slittingCreateChildLoading}
            mutateDisabled={slittingCreateChildLoading || isProducedRollLocked(row.original)}
            onReprint={() => void handleSlittingProducedRollReprint(row.original)}
            onEdit={() => {
              const roll = row.original
              setSlittingEditForm({
                trimWastage: fieldText(roll.trimWastage),
                laminationWastage: fieldText(roll.laminationWastage),
                slitterWastage: fieldText(roll.slitterWastage),
                eclWastage: fieldText(roll.eclWastage),
                printedWastage: fieldText(roll.printedWastage),
                balanceweight:
                  roll.parentBalanceWeight != null
                    ? String(roll.parentBalanceWeight)
                    : roll.balanceWeight != null
                      ? String(roll.balanceWeight)
                      : "",
                operatorName: roll.operatorName ?? "",
                shift: roll.shift ?? "",
                size: fieldText(roll.size),
                gsm: fieldText(roll.gsm),
                mcSpeed: fieldText(roll.mcSpeed),
                noOfRolls: fieldText(roll.noOfCuts),
                meter: fieldText(roll.meter),
              })
              setSlittingEditRoll(roll)
            }}
            onDelete={() => void handleSlittingProducedRollDelete(row.original)}
          />
        ),
      },
    ],
    [wipPrintingTemplate, slittingCreateChildLoading, slittingSelectedWo]
  )


  const loadedWeight = Number(parent?.roll?.netweight) || 0
  const outputKg = slittingOutputKg(
    loadedWeight,
    slittingWasteTotal(slittingAddRollForm ?? {}),
    slittingAddRollForm?.balanceweight || ""
  )

  const handleConsumeSlittingRoll = async () => {
    const form = slittingAddRollForm
    const wo = slittingSelectedWo
    if (!form || wo?.itemId == null) return
    if (!form.operatorName?.trim()) {
      setSlittingCreateChildMessage("Select an operator.")
      return
    }
    if (!form.shift?.trim()) {
      setSlittingCreateChildMessage("Select a shift.")
      return
    }
    const machineId = Number(form.machineId)
    if (!machineId) {
      setSlittingCreateChildMessage("Select a machine.")
      return
    }
    const size = parseNonNegativeDecimal(form.size || "") ?? Number(form.roll?.size)
    if (!(size > 0)) {
      setSlittingCreateChildMessage("Enter a size.")
      return
    }
    const trim = parseNonNegativeDecimal(form.trimWastage || "") ?? 0
    const balance = parseNonNegativeDecimal(form.balanceweight || "") ?? 0
    const inputWeight = Number(form.roll?.netweight) || 0
    const wasteKg = slittingWasteTotal(form)
    const outputWeight = slittingOutputKg(inputWeight, wasteKg, form.balanceweight || "")
    const noOfRolls = Math.round(parseNonNegativeDecimal(form.noOfRolls || "") ?? 1)
    const gsm = parseNonNegativeDecimal(form.gsm || "")
    const mcSpeed = parseNonNegativeDecimal(form.mcSpeed || "")
    const meter = parseNonNegativeDecimal(form.meter || "")
    if (!(inputWeight > 0)) {
      setSlittingCreateChildMessage("Loaded roll has no weight.")
      return
    }
    if (outputWeight <= 0) {
      setSlittingCreateChildMessage("Output must be greater than zero. Wastage and balance are using the whole loaded roll.")
      return
    }
    try {
      setSlittingCreateChildLoading(true)
      setSlittingCreateChildMessage(null)
      const result = await consumeSlittingRoll(form.jobCardId, {
        parentRollId: form.roll.id,
        itemId: wo.itemId,
        micron: form.micron ? parseFloat(form.micron) : undefined,
        gradeId: form.parent?.gradeId,
        size,
        gsm: gsm ?? undefined,
        mcSpeed: mcSpeed ?? undefined,
        noOfCuts: noOfRolls >= 1 ? noOfRolls : 1,
        meter: meter ?? undefined,
        trimWastage: trim,
        laminationWastage: parseNonNegativeDecimal(form.laminationWastage || "") ?? 0,
        slitterWastage: parseNonNegativeDecimal(form.slitterWastage || "") ?? 0,
        eclWastage: parseNonNegativeDecimal(form.eclWastage || "") ?? 0,
        printedWastage: parseNonNegativeDecimal(form.printedWastage || "") ?? 0,
        wastage: wasteKg,
        balanceWeight: balance,
        operatorName: form.operatorName.trim(),
        shift: form.shift.trim(),
        machineId,
        children: [{ size, netweight: outputWeight }],
      })
      const created = result.rolls ?? []
      if (wipPrintingTemplate && created.length > 0) {
        try {
          for (const roll of created) {
            const job = await createPrintJob({
              name: `Slitting - ${form.jobCardNumber}`,
              template_id: wipPrintingTemplate.id,
              copies: 1,
              data: {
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
                jobCard: { id: form.jobCardId, jobCardNumber: form.jobCardNumber },
                roll: {
                  id: roll.id,
                  createdAt: newRollCreatedAt(),
                  barcode: roll.barcode,
                  size: roll.size,
                  netweight: roll.netweight,
                  micron: roll.micron,
                  wastage: roll.wastage,
                  trimWastage: trim,
                  operatorName: form.operatorName.trim(),
                  shift: form.shift.trim(),
                  itemName: wo.itemName ?? null,
                },
              },
            })
            pollPrintJob(job.id)
          }
          setSlittingCreateChildMessage(
            `Loaded roll consumed. ${created.length} finished roll${created.length === 1 ? "" : "s"} created and labels sent to the printer.`
          )
        } catch {
          setSlittingCreateChildMessage(
            `Loaded roll consumed. ${created.length} finished roll${created.length === 1 ? "" : "s"} created. Label printing failed; reprint from the list.`
          )
        }
      } else {
        const count = created.length || 1
        setSlittingCreateChildMessage(
          `Loaded roll consumed. ${count} finished roll${count === 1 ? "" : "s"} created.`
        )
      }
      setSlittingRollsRefreshKey?.((key: number) => key + 1)
    } catch (error) {
      setSlittingCreateChildMessage(jobCardApiErrorMessage(error, "Could not consume this roll."))
    } finally {
      setSlittingCreateChildLoading(false)
    }
  }

  const slittingParentLoader = (
          <div className="mb-4 space-y-1">
            <Label htmlFor="floor-slitting-barcode" className="text-xs text-gray-600 dark:text-gray-400">
              Barcode (parent roll)
            </Label>
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">
              {slittingSelectedWo ? "Scan a roll from this work order. Steps after printing must be skipped or complete." : "Scan a roll whose routing includes Slitting, once the steps after printing are skipped or complete."}
            </p>
            <div className="flex flex-wrap items-center gap-2 max-w-2xl">
              <div className="relative min-w-[min(100%,18rem)] flex-1">
                <ScanBarcode className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                <Input
                  id="floor-slitting-barcode"
                  type="text"
                  placeholder="Scan or enter parent roll barcode"
                  value={floorSlittingBarcode}
                  onChange={(e) => {
                    setFloorSlittingBarcode(e.target.value)
                    setFloorSlittingBarcodeError(null)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault()
                      void handleFloorSlittingBarcodeSubmit()
                    }
                  }}
                  disabled={floorSlittingBarcodeChecking}
                  className="pl-9"
                  autoComplete="off"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="whitespace-nowrap"
                disabled={floorSlittingBarcodeChecking || floorSlittingParentRollsLoading}
                onClick={() => void openFloorSlittingParentPicker()}
              >
                Select Stock
              </Button>
            </div>
            {floorSlittingBarcodeError && <p className="text-sm text-red-500">{floorSlittingBarcodeError}</p>}
          </div>
  )

  return (
    <>
      {slittingSelectedWo ? (
        <div className="space-y-4 mt-4">
          <div className="flex flex-col-reverse gap-2">
            <div>
              <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Loaded parent</h4>
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
                Load one roll. Output is the loaded weight minus wastage and the balance roll.
              </p>
              {slittingRollsLoading ? (
                <p className="text-sm text-gray-500 dark:text-gray-400">Loading…</p>
              ) : !parent ? (
                <div className="space-y-3">
                  <p className="text-sm text-gray-500 dark:text-gray-400">
                    No roll currently loaded for this work order.
                  </p>
                  {slittingParentLoader}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="rounded-md border border-gray-200 dark:border-gray-700 overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50">
                          <th className="text-left py-1.5 px-2 font-medium text-gray-700 dark:text-gray-300">
                            Job card
                          </th>
                          <th className="text-left py-1.5 px-2 font-medium text-gray-700 dark:text-gray-300">
                            Barcode
                          </th>
                          <th className="text-left py-1.5 px-2 font-medium text-gray-700 dark:text-gray-300">
                            Stage
                          </th>
                          <th className="text-left py-1.5 px-2 font-medium text-gray-700 dark:text-gray-300">
                            Structure
                          </th>
                          <th className="text-left py-1.5 px-2 font-medium text-gray-700 dark:text-gray-300">
                            Size
                          </th>
                          <th className="text-left py-1.5 px-2 font-medium text-gray-700 dark:text-gray-300">
                            Micron
                          </th>
                          <th className="text-left py-1.5 px-2 font-medium text-gray-700 dark:text-gray-300">
                            Input weight
                          </th>
                          <th className="text-left py-1.5 px-2 font-medium text-gray-700 dark:text-gray-300" />
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="border-b border-gray-100 dark:border-gray-700/50 last:border-0">
                          <td className="py-1.5 px-2 text-gray-900 dark:text-gray-100">
                            {parent.jobCardNumber}
                          </td>
                          <td className="py-1.5 px-2 font-mono text-gray-900 dark:text-gray-100">
                            {parent.roll.barcode}
                          </td>
                          <td className="py-1.5 px-2 text-gray-600 dark:text-gray-400">
                            {stageLabel(parent.roll.stage)}
                          </td>
                          <td className="py-1.5 px-2 text-gray-600 dark:text-gray-400">
                            {displayValue(parent.roll.item_name ?? parent.roll.itemName)}
                          </td>
                          <td className="py-1.5 px-2 text-gray-600 dark:text-gray-400">
                            {displayValue(parent.roll.size)}
                          </td>
                          <td className="py-1.5 px-2 text-gray-600 dark:text-gray-400">
                            {displayValue(parent.roll.micron)}
                          </td>
                          <td className="py-1.5 px-2 text-gray-600 dark:text-gray-400">
                            {formatWeightWithMeter(parent.roll.netweight, parent.roll.meter)}
                          </td>
                          <td className="py-1.5 px-2 text-right">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              title="Remove loaded roll"
                              disabled={slittingCreateChildLoading}
                              onClick={() => void handleUnloadSlittingRoll(parent.jobCardId, parent.roll.id)}
                            >
                              <X className="h-4 w-4" />
                            </Button>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {slittingAddRollForm && (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
                      <div className="space-y-1">
                        <Label className="text-xs text-gray-600 dark:text-gray-400">Operator</Label>
                        <Select
                          value={
                            slittingAddRollForm.operatorName &&
                            slittingOperators.includes(slittingAddRollForm.operatorName)
                              ? slittingAddRollForm.operatorName
                              : undefined
                          }
                          onValueChange={(operatorName) =>
                            setSlittingAddRollForm((prev: any) => (prev ? { ...prev, operatorName } : prev))
                          }
                        >
                          <SelectTrigger size="sm" className="h-8 w-40">
                            <SelectValue placeholder="Select" />
                          </SelectTrigger>
                          <SelectContent>
                            {slittingOperators.map((name) => (
                              <SelectItem key={name} value={name}>
                                {name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-gray-600 dark:text-gray-400">Shift</Label>
                        <Select
                          value={slittingAddRollForm.shift || undefined}
                          onValueChange={(shift) =>
                            setSlittingAddRollForm((prev: any) => (prev ? { ...prev, shift } : prev))
                          }
                        >
                          <SelectTrigger size="sm" className="h-8 w-20">
                            <SelectValue placeholder="Shift" />
                          </SelectTrigger>
                          <SelectContent>
                            {SLITTING_SHIFTS.map((shiftOption) => (
                              <SelectItem key={shiftOption} value={shiftOption}>
                                {shiftOption}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-gray-600 dark:text-gray-400">Machine</Label>
                        <Select
                          value={
                            slittingAddRollForm.machineId &&
                            slittingMachines.some((machine) => String(machine.id) === String(slittingAddRollForm.machineId))
                              ? String(slittingAddRollForm.machineId)
                              : undefined
                          }
                          onValueChange={(machineId) =>
                            setSlittingAddRollForm((prev: any) => (prev ? { ...prev, machineId } : prev))
                          }
                        >
                          <SelectTrigger size="sm" className="h-8 w-44">
                            <SelectValue placeholder="Select" />
                          </SelectTrigger>
                          <SelectContent>
                            {slittingMachines.map((machine) => (
                              <SelectItem key={machine.id} value={String(machine.id)}>
                                {machine.machineName || machine.machineCode}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-gray-600 dark:text-gray-400">MC speed</Label>
                        <NonNegativeDecimalInput
                          className="h-8 w-full"
                          value={slittingAddRollForm.mcSpeed || ""}
                          onValueChange={(mcSpeed) =>
                            setSlittingAddRollForm((prev: any) => (prev ? { ...prev, mcSpeed } : prev))
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-gray-600 dark:text-gray-400">Size</Label>
                        <NonNegativeDecimalInput
                          className="h-8 w-full"
                          value={slittingAddRollForm.size || ""}
                          onValueChange={(size) =>
                            setSlittingAddRollForm((prev: any) => (prev ? { ...prev, size } : prev))
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-gray-600 dark:text-gray-400">GSM</Label>
                        <NonNegativeDecimalInput
                          className="h-8 w-full"
                          value={slittingAddRollForm.gsm || ""}
                          onValueChange={(gsm) =>
                            setSlittingAddRollForm((prev: any) => (prev ? { ...prev, gsm } : prev))
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-gray-600 dark:text-gray-400">No. of rolls</Label>
                        <NonNegativeDecimalInput
                          className="h-8 w-full"
                          value={slittingAddRollForm.noOfRolls || ""}
                          onValueChange={(noOfRolls) =>
                            setSlittingAddRollForm((prev: any) => (prev ? { ...prev, noOfRolls } : prev))
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-gray-600 dark:text-gray-400">Prod mtr</Label>
                        <NonNegativeDecimalInput
                          className="h-8 w-full"
                          value={slittingAddRollForm.meter || ""}
                          onValueChange={(meter) =>
                            setSlittingAddRollForm((prev: any) => (prev ? { ...prev, meter } : prev))
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-gray-600 dark:text-gray-400">Lam wastage (kg)</Label>
                        <NonNegativeDecimalInput
                          className="h-8 w-full"
                          value={slittingAddRollForm.laminationWastage || ""}
                          onValueChange={(laminationWastage) =>
                            setSlittingAddRollForm((prev: any) => (prev ? { ...prev, laminationWastage } : prev))
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-gray-600 dark:text-gray-400">Slitter wastage (kg)</Label>
                        <NonNegativeDecimalInput
                          className="h-8 w-full"
                          value={slittingAddRollForm.slitterWastage || ""}
                          onValueChange={(slitterWastage) =>
                            setSlittingAddRollForm((prev: any) => (prev ? { ...prev, slitterWastage } : prev))
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-gray-600 dark:text-gray-400">Trim wastage (kg)</Label>
                        <NonNegativeDecimalInput
                          className="h-8 w-full"
                          value={slittingAddRollForm.trimWastage || ""}
                          onValueChange={(trimWastage) =>
                            setSlittingAddRollForm((prev: any) => (prev ? { ...prev, trimWastage } : prev))
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-gray-600 dark:text-gray-400">Extrusion wastage (kg)</Label>
                        <NonNegativeDecimalInput
                          className="h-8 w-full"
                          value={slittingAddRollForm.eclWastage || ""}
                          onValueChange={(eclWastage) =>
                            setSlittingAddRollForm((prev: any) => (prev ? { ...prev, eclWastage } : prev))
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-gray-600 dark:text-gray-400">Printing wastage (kg)</Label>
                        <NonNegativeDecimalInput
                          className="h-8 w-full"
                          value={slittingAddRollForm.printedWastage || ""}
                          onValueChange={(printedWastage) =>
                            setSlittingAddRollForm((prev: any) => (prev ? { ...prev, printedWastage } : prev))
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-gray-600 dark:text-gray-400">Balance (kg)</Label>
                        <NonNegativeDecimalInput
                          className="h-8 w-full"
                          value={slittingAddRollForm.balanceweight || ""}
                          onValueChange={(balanceweight) =>
                            setSlittingAddRollForm((prev: any) => (prev ? { ...prev, balanceweight } : prev))
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-gray-600 dark:text-gray-400">Roll wt (kg)</Label>
                        <Input
                          className="h-8 w-full"
                          value={loadedWeight > 0 ? outputKg.toFixed(2) : ""}
                          readOnly
                          disabled
                        />
                      </div>
                      <p className="col-span-full text-xs text-gray-500 dark:text-gray-400">
                        Roll wt = loaded weight − lam − slitter − trim − extrusion − printing − balance
                        {parent?.roll?.netweight != null
                          ? ` · loaded ${Number(parent.roll.netweight).toFixed(2)} kg`
                          : ""}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between gap-3 mb-1">
                <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300">Produced rolls</h4>
                {!slittingChildRollsLoading && (
                  <div className="rounded-[2px] border border-zinc-600 overflow-hidden">
                    <table className="w-full text-xs">
                      <tbody>
                        <tr>
                          <td className="py-2 px-3 text-gray-900 dark:text-zinc-300 font-medium bg-sidebar border-r border-zinc-600">
                            Total produced rolls
                          </td>
                          <td className="py-2 px-3 text-gray-900 dark:text-zinc-300 font-semibold border-r border-zinc-600">
                            {slittingProducedTotals.rollCount}
                          </td>
                          <td className="py-2 px-3 text-gray-900 dark:text-zinc-300 font-medium bg-sidebar border-r border-zinc-600">
                            Wastage (kg)
                          </td>
                          <td className="py-2 px-3 text-gray-900 dark:text-zinc-300 font-semibold">
                            {slittingProducedTotals.totalWastage.toFixed(2)} kg
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              {slittingChildRollsLoading ? (
                <p className="text-sm text-gray-500 dark:text-gray-400">Loading rolls…</p>
              ) : slittingChildRollsFromDb.length === 0 ? (
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  No finished rolls yet. Consume the loaded roll to create them.
                </p>
              ) : (
                <DataTable
                  columns={slittingProducedRollColumns}
                  data={slittingChildRollsFromDb}
                  scrollable
                  scrollHeight="45vh"
                  compact
                  size="xs"
                  showSelectionSummary={false}
                />
              )}
            </div>
          </div>

          <div className="mt-4 pt-4 border-t border-gray-200 dark:border-gray-700 flex items-center justify-between gap-4 flex-wrap">
            {!slittingRollsLoading && parent && slittingAddRollForm && (
              <Button
                type="button"
                variant="default"
                size="sm"
                className="gap-2"
                disabled={slittingCreateChildLoading}
                onClick={() => void handleConsumeSlittingRoll()}
              >
                <Printer className="h-4 w-4" />
                Consume roll
              </Button>
            )}
            {slittingCreateChildMessage && (
              <p className="text-xs text-gray-600 dark:text-gray-400">{slittingCreateChildMessage}</p>
            )}
          </div>
        </div>
      ) : (
        <>
          {slittingParentLoader}

          {slittingLoading ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">Loading…</p>
          ) : slittingError ? (
            <p className="text-sm text-red-600 dark:text-red-400">{slittingError}</p>
          ) : slittingWorkOrders.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">No work orders found.</p>
          ) : (
            <DataTable
              columns={floorWorkOrderColumns}
              data={slittingWorkOrders}
              getRowId={(row) => String(row.id)}
              onRowClick={(wo) => setSlittingSelectedWo(wo)}
              scrollable
              scrollHeight="65vh"
              showSelectionSummary={false}
            />
          )}
        </>
      )}
          {floorSlittingParentPickerOpen && (
            <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
              <Card className="w-full max-w-5xl max-h-[90vh] overflow-y-auto">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-4">
                  <div>
                    <CardTitle>Select parent roll</CardTitle>
                    <CardDescription>
                      {slittingSelectedWo
                        ? "Pick a roll from this work order. Steps after printing must be skipped or complete."
                        : "Only rolls whose routing includes Slitting, and whose steps after printing are skipped or already complete."}
                    </CardDescription>
                  </div>
                  <Button variant="ghost" size="sm" onClick={closeFloorSlittingParentPicker} className="h-8 w-8 p-0">
                    <X className="h-4 w-4" />
                  </Button>
                </CardHeader>
                <CardContent>
                  {floorSlittingParentRollsLoading ? (
                    <div className="flex items-center justify-center h-64">
                      <div className="text-center">
                        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-500 mx-auto mb-4" />
                        <p className="text-gray-600 dark:text-gray-400">Loading stock…</p>
                      </div>
                    </div>
                  ) : (
                    <>
                      {floorSlittingParentRollsError && (
                        <p className="text-sm text-red-500 mb-3">{floorSlittingParentRollsError}</p>
                      )}
                      <DataTable
                        key="floor-slitting-parent-picker"
                        columns={floorSlittingParentStockColumns}
                        data={floorSlittingParentRolls}
                        getRowId={(row: any) => String(row.id)}
                        singleRowSelection
                        scrollable
                        scrollHeight="60vh"
                        bulkActions={(selectedRows: any[]) => (
                          <Button
                            size="sm"
                            disabled={floorSlittingBarcodeChecking}
                            onClick={async () => {
                              const selected = selectedRows[0]
                              const barcode = selected?.barcode?.trim()
                              if (!barcode) return
                              await applyFloorSlittingFromBarcode(barcode, { closePicker: true })
                            }}
                          >
                            {floorSlittingBarcodeChecking ? "Loading…" : "Load Selected Roll"}
                          </Button>
                        )}
                      />
                    </>
                  )}
                </CardContent>
                <CardFooter>
                  <div className="w-full flex justify-end gap-2">
                    <Button type="button" variant="outline" onClick={closeFloorSlittingParentPicker}>
                      Close
                    </Button>
                  </div>
                </CardFooter>
              </Card>
            </div>
          )}

      <Dialog
        open={Boolean(slittingEditRoll)}
        onOpenChange={(open) => {
          if (!open) setSlittingEditRoll(null)
        }}
      >
        <DialogContent className={producedRollEditDialogClassName}>
          <DialogHeader>
            <DialogTitle>Edit produced roll</DialogTitle>
            <DialogDescription>
              Output is recalculated from the loaded weight, wastage, and balance.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <ProducedRollEditField label="Operator">
              <Select
                value={
                  slittingEditForm.operatorName && slittingOperators.includes(slittingEditForm.operatorName)
                    ? slittingEditForm.operatorName
                    : undefined
                }
                onValueChange={(operatorName) => setSlittingEditForm((prev) => ({ ...prev, operatorName }))}
              >
                <SelectTrigger size="sm" className="h-7 w-full px-1.5 text-xs">
                  <SelectValue placeholder="Select" />
                </SelectTrigger>
                <SelectContent>
                  {slittingOperators.map((name) => (
                    <SelectItem key={name} value={name}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </ProducedRollEditField>
            <ProducedRollEditField label="Shift">
              <Select
                value={slittingEditForm.shift || undefined}
                onValueChange={(shift) => setSlittingEditForm((prev) => ({ ...prev, shift }))}
              >
                <SelectTrigger size="sm" className="h-7 w-full px-1.5 text-xs">
                  <SelectValue placeholder="Shift" />
                </SelectTrigger>
                <SelectContent>
                  {SLITTING_SHIFTS.map((shiftOption) => (
                    <SelectItem key={shiftOption} value={shiftOption}>
                      {shiftOption}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </ProducedRollEditField>
            <ProducedRollEditField label="MC speed">
              <NonNegativeDecimalInput
                className={producedRollEditInputClassName}
                value={slittingEditForm.mcSpeed}
                onValueChange={(mcSpeed) => setSlittingEditForm((prev) => ({ ...prev, mcSpeed }))}
              />
            </ProducedRollEditField>
            <ProducedRollEditField label="Size">
              <NonNegativeDecimalInput
                className={producedRollEditInputClassName}
                value={slittingEditForm.size}
                onValueChange={(size) => setSlittingEditForm((prev) => ({ ...prev, size }))}
              />
            </ProducedRollEditField>
            <ProducedRollEditField label="GSM">
              <NonNegativeDecimalInput
                className={producedRollEditInputClassName}
                value={slittingEditForm.gsm}
                onValueChange={(gsm) => setSlittingEditForm((prev) => ({ ...prev, gsm }))}
              />
            </ProducedRollEditField>
            <ProducedRollEditField label="No. of rolls">
              <NonNegativeDecimalInput
                className={producedRollEditInputClassName}
                value={slittingEditForm.noOfRolls}
                onValueChange={(noOfRolls) => setSlittingEditForm((prev) => ({ ...prev, noOfRolls }))}
              />
            </ProducedRollEditField>
            <ProducedRollEditField label="Prod mtr">
              <NonNegativeDecimalInput
                className={producedRollEditInputClassName}
                value={slittingEditForm.meter}
                onValueChange={(meter) => setSlittingEditForm((prev) => ({ ...prev, meter }))}
              />
            </ProducedRollEditField>
            <ProducedRollEditField label="Lam wastage (kg)">
              <NonNegativeDecimalInput
                className={producedRollEditInputClassName}
                value={slittingEditForm.laminationWastage}
                onValueChange={(laminationWastage) => setSlittingEditForm((prev) => ({ ...prev, laminationWastage }))}
              />
            </ProducedRollEditField>
            <ProducedRollEditField label="Slitter wastage (kg)">
              <NonNegativeDecimalInput
                className={producedRollEditInputClassName}
                value={slittingEditForm.slitterWastage}
                onValueChange={(slitterWastage) => setSlittingEditForm((prev) => ({ ...prev, slitterWastage }))}
              />
            </ProducedRollEditField>
            <ProducedRollEditField label="Trim wastage (kg)">
              <NonNegativeDecimalInput
                className={producedRollEditInputClassName}
                value={slittingEditForm.trimWastage}
                onValueChange={(trimWastage) => setSlittingEditForm((prev) => ({ ...prev, trimWastage }))}
              />
            </ProducedRollEditField>
            <ProducedRollEditField label="Extrusion wastage (kg)">
              <NonNegativeDecimalInput
                className={producedRollEditInputClassName}
                value={slittingEditForm.eclWastage}
                onValueChange={(eclWastage) => setSlittingEditForm((prev) => ({ ...prev, eclWastage }))}
              />
            </ProducedRollEditField>
            <ProducedRollEditField label="Printing wastage (kg)">
              <NonNegativeDecimalInput
                className={producedRollEditInputClassName}
                value={slittingEditForm.printedWastage}
                onValueChange={(printedWastage) => setSlittingEditForm((prev) => ({ ...prev, printedWastage }))}
              />
            </ProducedRollEditField>
            <ProducedRollEditField label="Balance (kg)">
              <NonNegativeDecimalInput
                className={producedRollEditInputClassName}
                value={slittingEditForm.balanceweight}
                onValueChange={(balanceweight) => setSlittingEditForm((prev) => ({ ...prev, balanceweight }))}
              />
            </ProducedRollEditField>
            <ProducedRollEditField label="Roll wt (kg)">
              <Input
                className={producedRollEditInputClassName}
                value={
                  slittingEditRoll
                    ? slittingOutputKg(
                        producedInputWeight(slittingEditRoll),
                        slittingWasteTotal(slittingEditForm),
                        slittingEditForm.balanceweight
                      ).toFixed(2)
                    : ""
                }
                readOnly
                disabled
              />
            </ProducedRollEditField>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setSlittingEditRoll(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={slittingEditSaving}
              onClick={async () => {
                const roll = slittingEditRoll
                if (!roll?.id) return
                const trimWastage = parseNonNegativeDecimal(slittingEditForm.trimWastage) ?? 0
                const balance = parseNonNegativeDecimal(slittingEditForm.balanceweight) ?? 0
                const wasteKg = slittingWasteTotal(slittingEditForm)
                const netweight = slittingOutputKg(
                  producedInputWeight(roll),
                  wasteKg,
                  slittingEditForm.balanceweight
                )
                const size = parseNonNegativeDecimal(slittingEditForm.size)
                const gsm = parseNonNegativeDecimal(slittingEditForm.gsm)
                const mcSpeed = parseNonNegativeDecimal(slittingEditForm.mcSpeed)
                const meter = parseNonNegativeDecimal(slittingEditForm.meter)
                const noOfRolls = Math.round(parseNonNegativeDecimal(slittingEditForm.noOfRolls) ?? 1)
                if (netweight <= 0) {
                  setSlittingCreateChildMessage(
                    "Output must be greater than zero. Wastage and balance are using the whole loaded roll."
                  )
                  return
                }
                try {
                  setSlittingEditSaving(true)
                  await updateProducedRoll(roll.id, {
                    netweight,
                    grossweight: netweight,
                    wastage: wasteKg,
                    trimWastage,
                    laminationWastage: parseNonNegativeDecimal(slittingEditForm.laminationWastage) ?? 0,
                    slitterWastage: parseNonNegativeDecimal(slittingEditForm.slitterWastage) ?? 0,
                    eclWastage: parseNonNegativeDecimal(slittingEditForm.eclWastage) ?? 0,
                    printedWastage: parseNonNegativeDecimal(slittingEditForm.printedWastage) ?? 0,
                    balanceWeight: balance,
                    size: size ?? null,
                    meter: meter ?? null,
                    gsm: gsm ?? null,
                    mcSpeed: mcSpeed ?? null,
                    noOfCuts: noOfRolls >= 1 ? noOfRolls : 1,
                    operatorName: slittingEditForm.operatorName.trim() || null,
                    shift: slittingEditForm.shift.trim() || null,
                  })
                  setSlittingCreateChildMessage("Produced roll updated.")
                  setSlittingEditRoll(null)
                  refreshSlittingProducedRolls()
                } catch (error) {
                  setSlittingCreateChildMessage(
                    jobCardApiErrorMessage(error, "Failed to update produced roll.")
                  )
                } finally {
                  setSlittingEditSaving(false)
                }
              }}
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
