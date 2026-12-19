import { CheckCircle, Plus, Printer, ScanBarcode, X } from "lucide-react"
import { useEffect, useMemo, useState } from "react"

import { DataTable } from "@/components/data-table"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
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
import { WorkOrderCreateDialog } from "@/components/work-order-create-dialog"
import { formatWeightWithMeter, inkGsmByInkWt } from "@/lib/film-calc"
import { newRollCreatedAt } from "@/lib/roll-created-at"
import { getItemsByGroupForMenu, type MenuItem } from "@/lib/item-api"
import {
  closeRollWithoutOutput,
  getAllJobCards,
  getClosedWithoutOutput,
  updateJobCard,
  undoCloseWithoutOutput,
  jobCardApiErrorMessage,
  updateProducedRoll,
  type ClosedWithoutOutputRoll,
} from "@/lib/job-card-api"
import {
  hasSemiConsumeChoice,
  NonNegativeDecimalInput,
  parseNonNegativeDecimal,
  parseOptionalNumber,
} from "@/lib/non-negative-decimal-input"
import { getAllOperators } from "@/lib/operator-api"
import { getProducedRollParentGroupKey } from "@/lib/table-filter-utils"
import type { WorkOrderTrack } from "@/lib/work-order-api"
import { getFloorWorkOrderColumns } from "../floor-work-order-columns"
import {
  ClosedWithoutOutputList,
  CloseWithoutOutputDialog,
  type ClosedWithoutOutputRow,
  type CloseWithoutOutputTarget,
} from "../close-without-output"
import {
  ProducedRollEditField,
  producedRollEditDialogClassName,
  producedRollEditInputClassName,
} from "../produced-roll-actions"

const RM_FILM_GROUP = "rm film"
const PRINTING_SHIFTS = ["A", "B"]

type PrintingPanelProps = any

function loadedRollBalance(roll: { balanceWeight?: number | null; balance_weight?: number | null } | null | undefined): number | null {
  const value = roll?.balanceWeight ?? roll?.balance_weight
  if (value == null || Number.isNaN(Number(value)) || Number(value) < 0) return null
  return Number(value)
}

function parseOptionalInt(raw: string): number | undefined {
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  const n = parseInt(trimmed, 10)
  return Number.isNaN(n) ? undefined : n
}

export function PrintingPanel(props: PrintingPanelProps) {
  const {
    printingSelectedWo,
    printingRollsLoading,
    printingLoadedRolls,
    setPrintingLoadedRolls,
    printingCreateChildLoading,
    setPrintingCreateChildLoading,
    setPrintingCreateChildMessage,
    getRollsStockById,
    setPrintingAddRollEditingField,
    setPrintingAddRollForm,
    printingAddRollForm,
    printingChildRollsLoading,
    printingProducedTotals,
    printingChildRollsFromDb,
    printingProducedRollColumns,
    printingProducedEditRoll,
    setPrintingProducedEditRoll,
    refreshPrintingProducedRolls,
    printingFormCommittedForRollId,
    wipPrintingTemplate,
    createPrintJob,
    getPrintJob,
    setPrintingPrintStatus,
    addPrintedRoll,
    setPrintingFormCommittedForRollId,
    getRollsStockByWorkOrder,
    setPrintingChildRollsFromDb,
    updateRollsStock,
    setPrintingSelectedWo,
    updateWorkOrder,
    setPrintingWorkOrders,
    printingTracks,
    setPrintingTracks,
    printingCreateChildMessage,
    printingLoading,
    printingError,
    printingWorkOrders,
    unloadFloorLoadedRoll,
    floorPrintingBarcode,
    setFloorPrintingBarcode,
    floorPrintingBarcodeError,
    setFloorPrintingBarcodeError,
    floorPrintingBarcodeChecking,
    handleFloorPrintingBarcodeSubmit,
    floorPrintingRmPickerOpen,
    floorPrintingRmRolls,
    floorPrintingRmRollsLoading,
    floorPrintingRmRollsError,
    floorPrintingRmStockColumns,
    openFloorPrintingRmPicker,
    closeFloorPrintingRmPicker,
    applyFloorPrintingFromBarcode,
    setPrintingRollsRefreshKey,
  } = props

  const [isAddWorkOrderOpen, setIsAddWorkOrderOpen] = useState(false)
  const [printingEditForm, setPrintingEditForm] = useState({
    size: "",
    micron: "",
    netweight: "",
    meter: "",
    plainWastage: "",
    printedWastage: "",
    inkGsm: "",
    noOfTag: "",
    noOfCuts: "",
    remark: "",
    balanceweight: "",
  })
  const [printingEditSaving, setPrintingEditSaving] = useState(false)
  const [printingConsumeTarget, setPrintingConsumeTarget] = useState<CloseWithoutOutputTarget | null>(null)
  const [printingConsumedRolls, setPrintingConsumedRolls] = useState<
    Array<ClosedWithoutOutputRoll & { jobCardId: number; jobCardNumber: string }>
  >([])
  const [printingConsumedRefreshKey, setPrintingConsumedRefreshKey] = useState(0)
  const [rmFilmItemFilter, setRmFilmItemFilter] = useState("all")
  const [rmFilmWarehouseFilter, setRmFilmWarehouseFilter] = useState<"all" | "virgin_rm" | "rm_balance">("all")
  const [rmFilmItems, setRmFilmItems] = useState<MenuItem[]>([])
  const [printingOperators, setPrintingOperators] = useState<string[]>([])

  useEffect(() => {
    let cancelled = false
    getAllOperators(0, 500)
      .then((ops) => {
        if (cancelled) return
        const names = ops
          .filter((op) => (op.operation ?? "").toLowerCase() === "printing")
          .map((op) => op.operatorName.trim())
          .filter(Boolean)
        setPrintingOperators(Array.from(new Set(names)))
      })
      .catch(() => {
        if (!cancelled) setPrintingOperators([])
      })
    return () => {
      cancelled = true
    }
  }, [])
  const floorWorkOrderColumns = useMemo(
    () =>
      getFloorWorkOrderColumns({
        showTrack: true,
        tracks: (printingTracks ?? {}) as Record<number, WorkOrderTrack>,
      }),
    [printingTracks]
  )

  useEffect(() => {
    if (!floorPrintingRmPickerOpen) {
      setRmFilmItemFilter("all")
      setRmFilmWarehouseFilter("all")
      return
    }
    let cancelled = false
    getItemsByGroupForMenu(RM_FILM_GROUP)
      .then((items) => {
        if (!cancelled) setRmFilmItems(items)
      })
      .catch(() => {
        if (!cancelled) setRmFilmItems([])
      })
    return () => {
      cancelled = true
    }
  }, [floorPrintingRmPickerOpen])

  useEffect(() => {
    if (!printingProducedEditRoll) return
    const roll = printingProducedEditRoll
    const balance = roll.parentBalanceWeight ?? roll.balanceWeight
    setPrintingEditForm({
      size: roll.size != null ? String(roll.size) : "",
      micron: roll.micron != null ? String(roll.micron) : "",
      netweight: roll.netweight != null ? String(roll.netweight) : "",
      meter: roll.meter != null ? String(roll.meter) : "",
      plainWastage: roll.plainWastage != null ? String(roll.plainWastage) : "",
      printedWastage: roll.printedWastage != null ? String(roll.printedWastage) : "",
      inkGsm: roll.inkGsm != null ? String(roll.inkGsm) : "",
      noOfTag: roll.noOfTag != null ? String(roll.noOfTag) : "",
      noOfCuts: roll.noOfCuts != null ? String(roll.noOfCuts) : "",
      remark: roll.remark != null ? String(roll.remark) : "",
      balanceweight: balance != null ? String(balance) : "",
    })
  }, [printingProducedEditRoll])

  const handleSavePrintingProducedEdit = async () => {
    const roll = printingProducedEditRoll
    if (!roll?.id) return
    const netweight = parseNonNegativeDecimal(printingEditForm.netweight)
    const plainWastage = parseNonNegativeDecimal(printingEditForm.plainWastage)
    const printedWastage = parseNonNegativeDecimal(printingEditForm.printedWastage)
    const meterValue = parseOptionalNumber(printingEditForm.meter)
    try {
      setPrintingEditSaving(true)
      await updateProducedRoll(roll.id, {
        size: parseOptionalNumber(printingEditForm.size),
        micron: parseOptionalNumber(printingEditForm.micron),
        netweight,
        meter: meterValue != null ? Math.round(meterValue) : null,
        grossweight: netweight,
        plainWastage,
        printedWastage,
        wastage: (plainWastage || 0) + (printedWastage || 0),
        inkGsm: parseNonNegativeDecimal(printingEditForm.inkGsm),
        noOfTag: parseOptionalInt(printingEditForm.noOfTag) ?? null,
        noOfCuts: parseOptionalInt(printingEditForm.noOfCuts) ?? null,
        remark: printingEditForm.remark.trim() || null,
        balanceWeight: parseNonNegativeDecimal(printingEditForm.balanceweight) ?? 0,
      })
      setPrintingCreateChildMessage("Produced roll updated.")
      setPrintingProducedEditRoll(null)
      refreshPrintingProducedRolls?.()
    } catch (error) {
      setPrintingCreateChildMessage(jobCardApiErrorMessage(error, "Failed to update produced roll."))
    } finally {
      setPrintingEditSaving(false)
    }
  }

  const rmFilmItemBadges = useMemo(() => {
    const fromMaster = rmFilmItems
      .map((item) => (item.item_code || item.name || "").trim())
      .filter(Boolean)
    if (fromMaster.length > 0) return fromMaster
    const unique = new Map<string, string>()
    for (const roll of floorPrintingRmRolls) {
      const code = (roll.itemCode || "").trim()
      if (code && !unique.has(code.toLowerCase())) unique.set(code.toLowerCase(), code)
    }
    return [...unique.values()]
  }, [rmFilmItems, floorPrintingRmRolls])

  const filteredFloorPrintingRmRolls = useMemo(() => {
    return floorPrintingRmRolls.filter((roll: { itemCode?: string | null; stage?: string | null }) => {
      if (rmFilmItemFilter !== "all") {
        const selected = rmFilmItemFilter.toLowerCase()
        if ((roll.itemCode || "").trim().toLowerCase() !== selected) return false
      }
      if (rmFilmWarehouseFilter !== "all") {
        const stage = (roll.stage ?? "").toLowerCase().replace(/-/g, "_")
        if (stage !== rmFilmWarehouseFilter) return false
      }
      return true
    })
  }, [floorPrintingRmRolls, rmFilmItemFilter, rmFilmWarehouseFilter])

  const calculatedInkGsmByInkWt = useMemo(() => {
    if (!printingAddRollForm) return null
    const roll = printingAddRollForm.roll
    const sizeMm =
      parseOptionalNumber(printingAddRollForm.size || "") ??
      (roll.size != null ? Number(roll.size) : null)
    const meter =
      parseOptionalNumber(printingAddRollForm.meter || "") ??
      (roll.meter != null ? Number(roll.meter) : null)
    return inkGsmByInkWt({
      inputKg: roll.netweight,
      outputKg: parseNonNegativeDecimal(printingAddRollForm.netweight || ""),
      plainWastageKg: parseNonNegativeDecimal(printingAddRollForm.plainWastage || "") ?? 0,
      printedWastageKg: parseNonNegativeDecimal(printingAddRollForm.printedWastage || "") ?? 0,
      balanceKg: printingAddRollForm.semiConsumed
        ? 0
        : parseNonNegativeDecimal(printingAddRollForm.balanceweight || ""),
      density: printingAddRollForm.parent?.density ?? roll.itemDensity ?? roll.item_density,
      micron: roll.micron ?? parseOptionalNumber(printingAddRollForm.micron || ""),
      gsm: roll.gsm ?? null,
      sizeMm,
      meter,
    })
  }, [printingAddRollForm])

  const handleUnloadPrintingRoll = async (jobCardId: number, rollId: number) => {
    try {
      setPrintingCreateChildLoading(true)
      setPrintingCreateChildMessage(null)
      await unloadFloorLoadedRoll(jobCardId, rollId, "printing")
      setPrintingCreateChildMessage("Loaded roll removed.")
    } catch (err: unknown) {
      const detail =
        (err as { response?: { data?: { detail?: string } }; message?: string })?.response?.data
          ?.detail ||
        (err as { message?: string })?.message ||
        "Could not unload roll."
      setPrintingCreateChildMessage(detail)
    } finally {
      setPrintingCreateChildLoading(false)
    }
  }

  useEffect(() => {
    if (!printingSelectedWo?.id) {
      setPrintingConsumedRolls([])
      return
    }
    let cancelled = false
    const run = async () => {
      try {
        const cards = await getAllJobCards(0, 20, printingSelectedWo.id, "Printing")
        const groups = await Promise.all(
          cards.map(async (card) => {
            const rolls = await getClosedWithoutOutput(card.id)
            return rolls.map((roll) => ({
              ...roll,
              jobCardId: card.id,
              jobCardNumber: card.jobCardNumber,
            }))
          })
        )
        if (!cancelled) setPrintingConsumedRolls(groups.flat())
      } catch {
        if (!cancelled) setPrintingConsumedRolls([])
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [printingSelectedWo?.id, printingConsumedRefreshKey])

  const printingConsumedRows = useMemo<ClosedWithoutOutputRow[]>(() => {
    return printingConsumedRolls.map((roll) => ({
      id: roll.id,
      jobCardId: roll.jobCardId,
      jobCardNumber: roll.jobCardNumber,
      label: "RM film",
      structure: roll.itemName || "—",
      weightLabel: roll.netweight != null ? `${Number(roll.netweight).toFixed(2)} kg` : "—",
      wastageLabel: roll.wastage != null ? `${Number(roll.wastage).toFixed(2)} kg` : "—",
      balanceLabel: roll.balanceWeight != null ? `${Number(roll.balanceWeight).toFixed(2)} kg` : "—",
    }))
  }, [printingConsumedRolls])

  const handlePrintingUndoConsumed = async (row: ClosedWithoutOutputRow) => {
    try {
      setPrintingCreateChildLoading(true)
      setPrintingCreateChildMessage(null)
      await undoCloseWithoutOutput(row.jobCardId, row.id)
      setPrintingCreateChildMessage("Consume undone. The film is back in stock.")
      setPrintingConsumedRefreshKey((key) => key + 1)
      setPrintingRollsRefreshKey((key: number) => key + 1)
    } catch (error) {
      setPrintingCreateChildMessage(jobCardApiErrorMessage(error, "Could not undo this consume."))
    } finally {
      setPrintingCreateChildLoading(false)
    }
  }

  const openPrintingConsume = (entry: { jobCardId: number; roll: any }) => {
    const roll = entry.roll
    const form = printingAddRollForm
    const selected = form?.roll?.id === roll.id
    if (selected && form.semiConsumed) return
    const plainWastageKg = selected ? parseNonNegativeDecimal(form.plainWastage || "") : null
    const printedWastageKg = selected ? parseNonNegativeDecimal(form.printedWastage || "") : null
    const balanceKg = selected ? parseNonNegativeDecimal(form.balanceweight || "") : loadedRollBalance(roll)
    const inkByWt = selected
      ? inkGsmByInkWt({
          inputKg: roll.netweight,
          outputKg: parseNonNegativeDecimal(form.netweight || ""),
          plainWastageKg: plainWastageKg ?? 0,
          printedWastageKg: printedWastageKg ?? 0,
          balanceKg: form.semiConsumed ? 0 : balanceKg,
          density: form.parent?.density ?? roll.itemDensity ?? roll.item_density,
          micron: roll.micron,
          gsm: roll.gsm ?? null,
          sizeMm: parseOptionalNumber(form.size || "") ?? (roll.size != null ? Number(roll.size) : null),
          meter:
            parseOptionalNumber(form.meter || "") ?? (roll.meter != null ? Number(roll.meter) : null),
        })
      : null
    setPrintingConsumeTarget({
      jobCardId: entry.jobCardId,
      rollId: roll.id,
      label: roll.barcode || "RM film",
      barcode: roll.barcode ?? "",
      structure: roll.item_name ?? roll.itemName ?? "",
      weightKg: roll.netweight != null ? Number(roll.netweight) : null,
      balanceKg,
      wastageKg:
        plainWastageKg != null || printedWastageKg != null ? (plainWastageKg || 0) + (printedWastageKg || 0) : null,
      plainWastageKg,
      printedWastageKg,
      inkGsm: selected ? parseNonNegativeDecimal(form.inkGsm || "") : null,
      inkGsmByInkWt: inkByWt,
    })
  }

  const handlePrintingConsume = async () => {
    const target = printingConsumeTarget
    if (!target) return
    try {
      setPrintingCreateChildLoading(true)
      setPrintingCreateChildMessage(null)
      await closeRollWithoutOutput(target.jobCardId, {
        rollId: target.rollId,
        wastage: target.wastageKg,
        plainWastage: target.plainWastageKg,
        printedWastage: target.printedWastageKg,
        inkGsm: target.inkGsm,
        inkGsmByInkWt: target.inkGsmByInkWt,
        balanceWeight: target.balanceKg != null && target.balanceKg > 0 ? target.balanceKg : undefined,
      })
      setPrintingAddRollForm((prev: any) => (prev?.roll?.id === target.rollId ? null : prev))
      setPrintingConsumeTarget(null)
      setPrintingCreateChildMessage(`${target.label} consumed. It will be a parent of the next printed roll.`)
      setPrintingConsumedRefreshKey((key) => key + 1)
      setPrintingRollsRefreshKey((key: number) => key + 1)
    } catch (error) {
      setPrintingCreateChildMessage(jobCardApiErrorMessage(error, "Could not consume this roll."))
      throw error
    } finally {
      setPrintingCreateChildLoading(false)
    }
  }

  return (
    <>
  {printingSelectedWo ? (
    <div className="space-y-4 mt-4">
      <div>
        <div className="flex flex-col-reverse gap-2">
          <div>
            <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Loaded rolls</h4>
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
              More than one roll can parent one printed roll. Consume uses a roll before that printed roll exists. X returns a roll to stock.
            </p>
            {printingRollsLoading ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">Loading…</p>
            ) : printingLoadedRolls.length === 0 ? (
              <div className="space-y-3">
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  No roll currently loaded for this work order.
                </p>
                <div className="space-y-1 max-w-2xl">
                  <Label htmlFor="floor-printing-barcode" className="text-xs text-gray-600 dark:text-gray-400">
                    Barcode
                  </Label>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative min-w-[min(100%,18rem)] flex-1">
                      <ScanBarcode className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                      <Input
                        id="floor-printing-barcode"
                        type="text"
                        placeholder="Scan or enter roll barcode"
                        value={floorPrintingBarcode}
                        onChange={(e) => {
                          setFloorPrintingBarcode(e.target.value)
                          setFloorPrintingBarcodeError(null)
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault()
                            void handleFloorPrintingBarcodeSubmit()
                          }
                        }}
                        disabled={floorPrintingBarcodeChecking}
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
                      disabled={floorPrintingBarcodeChecking || floorPrintingRmRollsLoading}
                      onClick={() => void openFloorPrintingRmPicker()}
                    >
                      Select Stock
                    </Button>
                  </div>
                  {floorPrintingBarcodeError && (
                    <p className="text-sm text-red-500">{floorPrintingBarcodeError}</p>
                  )}
                </div>
                {floorPrintingRmPickerOpen && (
                  <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
                    <Card className="w-full max-w-5xl max-h-[90vh] overflow-y-auto">
                      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-4">
                        <div>
                          <CardTitle>Select RM Film roll</CardTitle>
                          <CardDescription>
                            Pick a roll to load into printing (same as scanning its barcode). Non-issued RM virgin and RM Balance rolls are listed.
                          </CardDescription>
                        </div>
                        <Button variant="ghost" size="sm" onClick={closeFloorPrintingRmPicker} className="h-8 w-8 p-0">
                          <X className="h-4 w-4" />
                        </Button>
                      </CardHeader>
                      <CardContent>
                        {floorPrintingRmRollsLoading ? (
                          <div className="flex items-center justify-center h-64">
                            <div className="text-center">
                              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-500 mx-auto mb-4" />
                              <p className="text-gray-600 dark:text-gray-400">Loading stock…</p>
                            </div>
                          </div>
                        ) : (
                          <>
                            {floorPrintingRmRollsError && (
                              <p className="text-sm text-red-500 mb-3">{floorPrintingRmRollsError}</p>
                            )}
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                              <div className="flex flex-wrap gap-2">
                                <Badge
                                  asChild
                                  variant={rmFilmItemFilter === "all" ? "default" : "outline"}
                                  className="cursor-pointer"
                                >
                                  <button type="button" onClick={() => setRmFilmItemFilter("all")}>
                                    All
                                  </button>
                                </Badge>
                                {rmFilmItemBadges.map((itemCode) => (
                                  <Badge
                                    key={itemCode}
                                    asChild
                                    variant={rmFilmItemFilter.toLowerCase() === itemCode.toLowerCase() ? "default" : "outline"}
                                    className="cursor-pointer"
                                  >
                                    <button type="button" onClick={() => setRmFilmItemFilter(itemCode)}>
                                      {itemCode}
                                    </button>
                                  </Badge>
                                ))}
                              </div>
                              <div className="flex flex-wrap gap-2 ml-auto">
                                {(
                                  [
                                    { value: "all", label: "ALL" },
                                    { value: "virgin_rm", label: "RM Virgin" },
                                    { value: "rm_balance", label: "RM Balance" },
                                  ] as const
                                ).map((warehouse) => (
                                  <Badge
                                    key={warehouse.value}
                                    asChild
                                    variant={rmFilmWarehouseFilter === warehouse.value ? "default" : "outline"}
                                    className="cursor-pointer"
                                  >
                                    <button type="button" onClick={() => setRmFilmWarehouseFilter(warehouse.value)}>
                                      {warehouse.label}
                                    </button>
                                  </Badge>
                                ))}
                              </div>
                            </div>
                            <DataTable
                              key={`floor-printing-rm-picker-${rmFilmItemFilter}-${rmFilmWarehouseFilter}`}
                              columns={floorPrintingRmStockColumns}
                              data={filteredFloorPrintingRmRolls}
                              getRowId={(row: any) => String(row.id)}
                              singleRowSelection
                              scrollable
                              scrollHeight="60vh"
                              bulkActions={(selectedRows: any[]) => (
                                <Button
                                  size="sm"
                                  disabled={floorPrintingBarcodeChecking}
                                  onClick={async () => {
                                    const selected = selectedRows[0]
                                    const barcode = selected?.barcode?.trim()
                                    if (!barcode) return
                                    await applyFloorPrintingFromBarcode(barcode, { closePicker: true })
                                  }}
                                >
                                  {floorPrintingBarcodeChecking ? "Loading…" : "Load Selected Roll"}
                                </Button>
                              )}
                            />
                          </>
                        )}
                      </CardContent>
                      <CardFooter>
                        <div className="w-full flex justify-end gap-2">
                          <Button type="button" variant="outline" onClick={closeFloorPrintingRmPicker}>
                            Close
                          </Button>
                        </div>
                      </CardFooter>
                    </Card>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-md border border-gray-200 dark:border-gray-700 overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50">
                      <th className="text-left py-1.5 px-1.5 font-medium text-gray-700 dark:text-gray-300 leading-tight whitespace-normal">
                        Job<br />card
                      </th>
                      <th className="text-left py-1.5 px-1.5 font-medium text-gray-700 dark:text-gray-300 leading-tight whitespace-normal">
                        Print operator<br />name
                      </th>
                      <th className="text-left py-1.5 px-1.5 font-medium text-gray-700 dark:text-gray-300 leading-tight whitespace-normal">
                        Shift
                      </th>
                      <th className="text-left py-1.5 px-1.5 font-medium text-gray-700 dark:text-gray-300 leading-tight whitespace-normal">
                        Structure
                      </th>
                      <th className="text-left py-1.5 px-1.5 font-medium text-gray-700 dark:text-gray-300 leading-tight whitespace-normal">
                        Size
                      </th>
                      <th className="text-left py-1.5 px-1.5 font-medium text-gray-700 dark:text-gray-300 leading-tight whitespace-normal">
                        Micron
                      </th>
                      <th className="text-left py-1.5 px-1.5 font-medium text-gray-700 dark:text-gray-300 leading-tight whitespace-normal">
                        Input<br />weight<br />(kg)
                      </th>
                      <th className="text-left py-1.5 px-1.5 font-medium text-gray-700 dark:text-gray-300 leading-tight whitespace-normal">
                        Output<br />weight<br />(kg)
                      </th>
                      <th className="text-left py-1.5 px-1.5 font-medium text-gray-700 dark:text-gray-300 leading-tight whitespace-normal">
                        Meter
                      </th>
                      <th className="text-left py-1.5 px-1.5 font-medium text-gray-700 dark:text-gray-300 leading-tight whitespace-normal">
                        Plain<br />wastage<br />(kg)
                      </th>
                      <th className="text-left py-1.5 px-1.5 font-medium text-gray-700 dark:text-gray-300 leading-tight whitespace-normal">
                        Printed<br />wastage<br />(kg)
                      </th>
                      <th className="text-left py-1.5 px-1.5 font-medium text-gray-700 dark:text-gray-300 leading-tight whitespace-normal">
                        No of<br />cuts
                      </th>
                      <th className="text-left py-1.5 px-1.5 font-medium text-gray-700 dark:text-gray-300 leading-tight whitespace-normal">
                        No of<br />tag
                      </th>
                      <th className="text-left py-1.5 px-1.5 font-medium text-gray-700 dark:text-gray-300 leading-tight whitespace-normal min-w-[9rem]">
                        Reason of tag
                      </th>
                      <th className="text-left py-1.5 px-1.5 font-medium text-gray-700 dark:text-gray-300 leading-tight whitespace-normal">
                        Ink<br />gsm
                      </th>
                      <th className="text-left py-1.5 px-1.5 font-medium text-gray-700 dark:text-gray-300 leading-tight whitespace-normal">
                        Ink gsm<br />(by ink wt)
                      </th>
                      <th className="text-left py-1.5 px-1.5 font-medium text-gray-700 dark:text-gray-300 leading-tight whitespace-normal">
                        Balance<br />weight<br />(kg)
                      </th>
                      <th className="text-left py-1.5 px-1.5 font-medium text-gray-700 dark:text-gray-300 leading-tight whitespace-normal">
                        Roll<br />continue
                      </th>
                      <th className="text-right py-1.5 px-1.5 font-medium text-gray-700 dark:text-gray-300"> </th>
                    </tr>
                  </thead>
                  <tbody>
                    {printingLoadedRolls.map(({ jobCardNumber, jobCardId, operatorName, shift, roll }: any) => {
                      const isSelected = printingAddRollForm?.roll.id === roll.id
                      return (
                        <tr
                          key={`${jobCardNumber}-${roll.id}`}
                          className={`border-b border-gray-100 dark:border-gray-700/50 last:border-0 cursor-pointer ${
                            isSelected ? "bg-gray-50 dark:bg-gray-800/40" : ""
                          }`}
                          onClick={async () => {
                            if (printingCreateChildLoading) return
                            if (printingAddRollForm?.roll.id === roll.id) return
                            const woItemId = printingSelectedWo?.itemId
                            if (woItemId == null) {
                              setPrintingCreateChildMessage("Work order has no item.")
                              return
                            }
                            try {
                              setPrintingAddRollForm({
                                jobCardNumber,
                                jobCardId,
                                roll,
                                parent: {
                                  gradeId: undefined,
                                  density: roll.itemDensity ?? roll.item_density ?? undefined,
                                },
                                size: roll.size != null ? String(roll.size) : "",
                                micron: roll.micron != null ? String(roll.micron) : "",
                                netweight: "",
                                meter: "",
                                grossweight: "",
                                wastage: "0",
                                plainWastage: "0",
                                printedWastage: "0",
                                inkGsm: "",
                                noOfTag: "",
                                noOfCuts: "",
                                remark: "",
                                operatorName: operatorName ?? "",
                                shift: shift ?? "",
                                balanceweight: loadedRollBalance(roll) != null ? String(loadedRollBalance(roll)) : "",
                                semiConsumed: false,
                              })
                              setPrintingAddRollEditingField(null)
                              const parent = await getRollsStockById(roll.id)
                              setPrintingAddRollForm((prev: any) => {
                                if (!prev || prev.roll.id !== roll.id) return prev
                                return {
                                  ...prev,
                                  parent: {
                                    gradeId: parent.gradeId ?? prev.parent.gradeId,
                                    density: parent.itemDensity ?? prev.parent.density,
                                  },
                                  balanceweight:
                                    parent.balanceWeight != null
                                      ? String(parent.balanceWeight)
                                      : prev.balanceweight,
                                  roll: {
                                    ...prev.roll,
                                    balanceWeight: parent.balanceWeight ?? loadedRollBalance(prev.roll),
                                    balance_weight: parent.balanceWeight ?? loadedRollBalance(prev.roll),
                                  },
                                }
                              })
                            } catch {
                              setPrintingCreateChildMessage("Failed to load parent roll.")
                            }
                          }}
                        >
                          <td className="py-1.5 px-1.5 text-gray-900 dark:text-gray-100">{jobCardNumber}</td>
                          <td className="py-1.5 px-1.5" onClick={(e) => e.stopPropagation()}>
                            {isSelected ? (
                              <Select
                                value={printingAddRollForm.operatorName || undefined}
                                onValueChange={(value) => {
                                  setPrintingAddRollForm((prev: any) =>
                                    prev && prev.roll.id === roll.id ? { ...prev, operatorName: value } : prev
                                  )
                                  setPrintingLoadedRolls((prev: any[]) =>
                                    prev.map((loaded) =>
                                      loaded.jobCardId === jobCardId ? { ...loaded, operatorName: value } : loaded
                                    )
                                  )
                                }}
                              >
                                <SelectTrigger size="sm" className="h-7 w-36 px-1.5 text-xs">
                                  <SelectValue placeholder="Select" />
                                </SelectTrigger>
                                <SelectContent>
                                  {Array.from(
                                    new Set(
                                      [...printingOperators, printingAddRollForm.operatorName].filter(
                                        (name) => Boolean(name?.trim())
                                      )
                                    )
                                  ).map((name) => (
                                    <SelectItem key={name} value={name}>
                                      {name}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            ) : (
                              <span className="text-gray-600 dark:text-gray-400">{operatorName || "—"}</span>
                            )}
                          </td>
                          <td className="py-1.5 px-1.5" onClick={(e) => e.stopPropagation()}>
                            {isSelected ? (
                              <Select
                                value={printingAddRollForm.shift || undefined}
                                onValueChange={(value) => {
                                  setPrintingAddRollForm((prev: any) =>
                                    prev && prev.roll.id === roll.id ? { ...prev, shift: value } : prev
                                  )
                                  setPrintingLoadedRolls((prev: any[]) =>
                                    prev.map((loaded) =>
                                      loaded.jobCardId === jobCardId ? { ...loaded, shift: value } : loaded
                                    )
                                  )
                                }}
                              >
                                <SelectTrigger size="sm" className="h-7 w-16 px-1.5 text-xs">
                                  <SelectValue placeholder="Shift" />
                                </SelectTrigger>
                                <SelectContent>
                                  {PRINTING_SHIFTS.map((shiftOption) => (
                                    <SelectItem key={shiftOption} value={shiftOption}>
                                      {shiftOption}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            ) : (
                              <span className="text-gray-600 dark:text-gray-400">{shift || "—"}</span>
                            )}
                          </td>
                          <td className="py-1.5 px-1.5 text-gray-600 dark:text-gray-400">{roll.item_name ?? roll.itemName ?? "—"}</td>
                          <td className="py-1.5 px-1.5 text-gray-600 dark:text-gray-400">{roll.size != null ? String(roll.size) : "—"}</td>
                          <td className="py-1.5 px-1.5 text-gray-600 dark:text-gray-400">{roll.micron != null ? String(roll.micron) : "—"}</td>
                          <td className="py-1.5 px-1.5 text-gray-600 dark:text-gray-400 whitespace-nowrap">{formatWeightWithMeter(roll.netweight, roll.meter)}</td>
                          <td className="py-1.5 px-1.5" onClick={(e) => e.stopPropagation()}>
                            <NonNegativeDecimalInput
                              className="h-7 w-14 px-1 text-xs"
                              disabled={!isSelected}
                              value={isSelected ? printingAddRollForm.netweight : ""}
                              onValueChange={(nextValue) =>
                                setPrintingAddRollForm((prev: any) =>
                                  prev && prev.roll.id === roll.id ? { ...prev, netweight: nextValue } : prev
                                )
                              }
                            />
                          </td>
                          <td className="py-1.5 px-1.5" onClick={(e) => e.stopPropagation()}>
                            <Input
                              type="number"
                              step="1"
                              className="h-7 w-12 px-1 text-xs"
                              disabled={!isSelected}
                              value={isSelected ? printingAddRollForm.meter : ""}
                              onChange={(e) =>
                                setPrintingAddRollForm((prev: any) =>
                                  prev && prev.roll.id === roll.id ? { ...prev, meter: e.target.value } : prev
                                )
                              }
                            />
                          </td>
                          <td className="py-1.5 px-1.5" onClick={(e) => e.stopPropagation()}>
                            <NonNegativeDecimalInput
                              className="h-7 w-14 px-1 text-xs"
                              disabled={!isSelected}
                              value={isSelected ? printingAddRollForm.plainWastage : ""}
                              onValueChange={(nextValue) =>
                                setPrintingAddRollForm((prev: any) =>
                                  prev && prev.roll.id === roll.id ? { ...prev, plainWastage: nextValue } : prev
                                )
                              }
                            />
                          </td>
                          <td className="py-1.5 px-1.5" onClick={(e) => e.stopPropagation()}>
                            <NonNegativeDecimalInput
                              className="h-7 w-14 px-1 text-xs"
                              disabled={!isSelected}
                              value={isSelected ? printingAddRollForm.printedWastage : ""}
                              onValueChange={(nextValue) =>
                                setPrintingAddRollForm((prev: any) =>
                                  prev && prev.roll.id === roll.id ? { ...prev, printedWastage: nextValue } : prev
                                )
                              }
                            />
                          </td>
                          <td className="py-1.5 px-1.5" onClick={(e) => e.stopPropagation()}>
                            <Input
                              type="number"
                              min={0}
                              step="1"
                              className="h-7 w-12 px-1 text-xs"
                              disabled={!isSelected}
                              value={isSelected ? printingAddRollForm.noOfCuts ?? "" : ""}
                              onChange={(e) =>
                                setPrintingAddRollForm((prev: any) =>
                                  prev && prev.roll.id === roll.id ? { ...prev, noOfCuts: e.target.value } : prev
                                )
                              }
                            />
                          </td>
                          <td className="py-1.5 px-1.5" onClick={(e) => e.stopPropagation()}>
                            <Input
                              type="number"
                              min={0}
                              step="1"
                              className="h-7 w-12 px-1 text-xs"
                              disabled={!isSelected}
                              value={isSelected ? printingAddRollForm.noOfTag ?? "" : ""}
                              onChange={(e) =>
                                setPrintingAddRollForm((prev: any) =>
                                  prev && prev.roll.id === roll.id ? { ...prev, noOfTag: e.target.value } : prev
                                )
                              }
                            />
                          </td>
                          <td className="py-1.5 px-1.5" onClick={(e) => e.stopPropagation()}>
                            <Input
                              type="text"
                              className="h-7 w-36 px-1.5 text-xs"
                              disabled={!isSelected}
                              value={isSelected ? printingAddRollForm.remark ?? "" : ""}
                              onChange={(e) =>
                                setPrintingAddRollForm((prev: any) =>
                                  prev && prev.roll.id === roll.id ? { ...prev, remark: e.target.value } : prev
                                )
                              }
                            />
                          </td>
                          <td className="py-1.5 px-1.5" onClick={(e) => e.stopPropagation()}>
                            <NonNegativeDecimalInput
                              className="h-7 w-12 px-1 text-xs"
                              disabled={!isSelected}
                              value={isSelected ? printingAddRollForm.inkGsm : ""}
                              onValueChange={(nextValue) =>
                                setPrintingAddRollForm((prev: any) =>
                                  prev && prev.roll.id === roll.id ? { ...prev, inkGsm: nextValue } : prev
                                )
                              }
                            />
                          </td>
                          <td className="py-1.5 px-1.5" onClick={(e) => e.stopPropagation()}>
                            <Input
                              type="text"
                              inputMode="decimal"
                              autoComplete="off"
                              className="h-7 w-14 px-1 text-xs"
                              disabled
                              readOnly
                              value={
                                isSelected && calculatedInkGsmByInkWt != null && calculatedInkGsmByInkWt >= 0
                                  ? String(calculatedInkGsmByInkWt)
                                  : ""
                              }
                            />
                          </td>
                          <td className="py-1.5 px-1.5" onClick={(e) => e.stopPropagation()}>
                            <NonNegativeDecimalInput
                              className="h-7 w-14 px-1 text-xs"
                              disabled={!isSelected || Boolean(isSelected && printingAddRollForm.semiConsumed)}
                              value={
                                isSelected
                                  ? printingAddRollForm.semiConsumed
                                    ? ""
                                    : printingAddRollForm.balanceweight
                                  : loadedRollBalance(roll) != null
                                    ? String(loadedRollBalance(roll))
                                    : ""
                              }
                              onValueChange={(nextValue) => {
                                const parsed = parseNonNegativeDecimal(nextValue)
                                setPrintingAddRollForm((prev: any) =>
                                  prev && prev.roll.id === roll.id
                                    ? {
                                        ...prev,
                                        balanceweight: nextValue,
                                        semiConsumed: parsed != null ? false : prev.semiConsumed,
                                      }
                                    : prev
                                )
                                setPrintingChildRollsFromDb((prev: any[]) =>
                                  prev.map((row) => {
                                    const parentIds = row.parentRollIds || (row.parentRollId != null ? [row.parentRollId] : [])
                                    if (parentIds.length > 0 && !parentIds.includes(roll.id)) return row
                                    return { ...row, parentBalanceWeight: parsed }
                                  })
                                )
                              }}
                              onValueBlur={async (nextValue) => {
                                if (!isSelected) return
                                if (printingAddRollForm.semiConsumed) return
                                const parsed = nextValue === "" ? null : parseNonNegativeDecimal(nextValue)
                                if (nextValue !== printingAddRollForm.balanceweight) {
                                  setPrintingAddRollForm((prev: any) =>
                                    prev && prev.roll.id === roll.id ? { ...prev, balanceweight: nextValue } : prev
                                  )
                                }
                                try {
                                  await updateRollsStock(roll.id, { balanceWeight: parsed })
                                  setPrintingLoadedRolls((prev: any[]) =>
                                    prev.map((loaded) =>
                                      loaded.roll.id === roll.id
                                        ? {
                                            ...loaded,
                                            roll: {
                                              ...loaded.roll,
                                              balanceWeight: parsed,
                                              balance_weight: parsed,
                                            },
                                          }
                                        : loaded
                                    )
                                  )
                                } catch {
                                  setPrintingCreateChildMessage("Failed to save balance weight.")
                                }
                              }}
                            />
                          </td>
                          <td className="py-1.5 px-1.5" onClick={(e) => e.stopPropagation()}>
                            <Checkbox
                              checked={Boolean(isSelected && printingAddRollForm.semiConsumed)}
                              disabled={
                                !isSelected ||
                                printingCreateChildLoading ||
                                printingConsumeTarget?.rollId === roll.id
                              }
                              aria-label="Roll continue"
                              title={
                                printingConsumeTarget?.rollId === roll.id
                                  ? "This roll is being consumed"
                                  : "Keep this roll loaded; do not create a balance roll"
                              }
                              onCheckedChange={(checked) => {
                                const isChecked = checked === true
                                setPrintingAddRollForm((prev: any) =>
                                  prev && prev.roll.id === roll.id
                                    ? {
                                        ...prev,
                                        semiConsumed: isChecked,
                                        balanceweight: isChecked ? "" : prev.balanceweight,
                                      }
                                    : prev
                                )
                                if (isChecked) {
                                  setPrintingChildRollsFromDb((prev: any[]) =>
                                    prev.map((row) => {
                                      const parentIds = row.parentRollIds || (row.parentRollId != null ? [row.parentRollId] : [])
                                      if (parentIds.length > 0 && !parentIds.includes(roll.id)) return row
                                      return { ...row, parentBalanceWeight: null }
                                    })
                                  )
                                  void updateRollsStock(roll.id, { balanceWeight: null })
                                    .then(() => {
                                      setPrintingLoadedRolls((prev: any[]) =>
                                        prev.map((loaded) =>
                                          loaded.roll.id === roll.id
                                            ? {
                                                ...loaded,
                                                roll: {
                                                  ...loaded.roll,
                                                  balanceWeight: null,
                                                  balance_weight: null,
                                                },
                                              }
                                            : loaded
                                        )
                                      )
                                    })
                                    .catch(() => {
                                      setPrintingCreateChildMessage("Failed to clear balance weight.")
                                    })
                                }
                              }}
                            />
                          </td>
                          <td className="py-1.5 px-1.5 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-6 px-1.5 text-xs"
                              title={
                                isSelected && printingAddRollForm.semiConsumed
                                  ? "Uncheck Roll continue to consume this roll"
                                  : "Use this roll now. It becomes a parent when the printed roll is created"
                              }
                              disabled={printingCreateChildLoading || Boolean(isSelected && printingAddRollForm.semiConsumed)}
                              onClick={() => openPrintingConsume({ jobCardId, roll })}
                            >
                              Consume
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6"
                              title="Remove loaded roll and return it to stock"
                              disabled={printingCreateChildLoading}
                              onClick={() => void handleUnloadPrintingRoll(jobCardId, roll.id)}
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

          <ClosedWithoutOutputList
            rows={printingConsumedRows}
            undoing={printingCreateChildLoading}
            onUndo={(row) => void handlePrintingUndoConsumed(row)}
          />

          <div>
            <div className="flex items-center justify-between gap-3 mb-1">
              <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300">Produced rolls</h4>
              {!printingChildRollsLoading && (
                <div className="rounded-[2px] border border-zinc-600 overflow-hidden">
                  <table className="w-full text-xs">
                    <tbody>
                      <tr>
                        <td className="py-2 px-3 text-gray-900 dark:text-zinc-300 font-medium bg-sidebar border-r border-zinc-600">Total produced rolls</td>
                        <td className="py-2 px-3 text-gray-900 dark:text-zinc-300 font-semibold border-r border-zinc-600">{printingProducedTotals.rollCount}</td>
                        <td className="py-2 px-3 text-gray-900 dark:text-zinc-300 font-medium bg-sidebar border-r border-zinc-600">Total output weight (kg)</td>
                        <td className="py-2 px-3 text-gray-900 dark:text-zinc-300 font-semibold border-r border-zinc-600">{printingProducedTotals.netWeight.toFixed(2)} kg</td>
                        <td className="py-2 px-3 text-gray-900 dark:text-zinc-300 font-medium bg-sidebar border-r border-zinc-600">Total plain wastage (kg)</td>
                        <td className="py-2 px-3 text-gray-900 dark:text-zinc-300 font-semibold border-r border-zinc-600">{printingProducedTotals.plainWastage.toFixed(2)} kg</td>
                        <td className="py-2 px-3 text-gray-900 dark:text-zinc-300 font-medium bg-sidebar border-r border-zinc-600">Total printed wastage (kg)</td>
                        <td className="py-2 px-3 text-gray-900 dark:text-zinc-300 font-semibold">{printingProducedTotals.printedWastage.toFixed(2)} kg</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            {printingChildRollsLoading ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">Loading rolls…</p>
            ) : printingChildRollsFromDb.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">No produced rolls found for this work order.</p>
            ) : (
              <DataTable
                columns={printingProducedRollColumns}
                data={printingChildRollsFromDb}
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
        {!printingRollsLoading && printingLoadedRolls.length > 0 && (
          <div className="flex gap-2">
            <Button
              type="button"
              variant="default"
              size="sm"
              className="gap-2"
              disabled={
                printingCreateChildLoading ||
                !hasSemiConsumeChoice(printingAddRollForm?.balanceweight, printingAddRollForm?.semiConsumed) ||
                (printingAddRollForm != null && printingFormCommittedForRollId === printingAddRollForm.roll.id)
              }
              onClick={async () => {
                const form = printingAddRollForm
                const wo = printingSelectedWo
                if (form && wo?.itemId != null) {
                  try {
                    setPrintingCreateChildLoading(true)
                    setPrintingCreateChildMessage(null)
                    const loadedOnCard = printingLoadedRolls.filter(
                      (entry: { jobCardId: number; roll: any }) => entry.jobCardId === form.jobCardId
                    )
                    if (loadedOnCard.length === 0) {
                      setPrintingCreateChildMessage("Load an RM roll before printing.")
                      return
                    }
                    const semiConsumed = Boolean(form.semiConsumed)
                    const balanceValue = semiConsumed ? null : parseNonNegativeDecimal(form.balanceweight || "")
                    if (!semiConsumed && balanceValue == null) {
                      setPrintingCreateChildMessage("Enter balance weight or tick Roll continue.")
                      return
                    }
                    const pendingIds = printingConsumedRolls
                      .filter((roll) => roll.jobCardId === form.jobCardId)
                      .map((roll) => roll.id)
                      .filter((id) => !loadedOnCard.some((entry: { roll: any }) => entry.roll.id === id))
                    const parentIds = [
                      ...loadedOnCard.map((entry: { roll: any }) => entry.roll.id),
                      ...pendingIds,
                    ]
                    const parentBalanceWeights = [
                      ...loadedOnCard.map((entry: { roll: any }) => {
                        if (entry.roll.id === form.roll.id) return semiConsumed ? null : balanceValue
                        return loadedRollBalance(entry.roll)
                      }),
                      ...pendingIds.map(() => null),
                    ]
                    const parentSemiConsumed = [
                      ...loadedOnCard.map((entry: { roll: any }) => {
                        if (entry.roll.id === form.roll.id) return semiConsumed
                        return loadedRollBalance(entry.roll) == null
                      }),
                      ...pendingIds.map(() => true),
                    ]
                    const netweightValue = parseNonNegativeDecimal(form.netweight || "") ?? undefined
                    const meterValue = parseOptionalNumber(form.meter || "")
                    const roundedMeterValue =
                      meterValue != null ? Math.round(meterValue) : undefined
                    const plainWastageValue = parseNonNegativeDecimal(form.plainWastage || "")
                    const printedWastageValue = parseNonNegativeDecimal(form.printedWastage || "")
                    const inkGsmValue = parseNonNegativeDecimal(form.inkGsm || "")
                    const inkGsmByInkWtValue =
                      calculatedInkGsmByInkWt != null && calculatedInkGsmByInkWt >= 0
                        ? calculatedInkGsmByInkWt
                        : null
                    const wastageValue =
                      plainWastageValue != null || printedWastageValue != null
                        ? (plainWastageValue || 0) + (printedWastageValue || 0)
                        : undefined
                    const noOfTagValue = parseOptionalInt(form.noOfTag || "")
                    const noOfCutsValue = parseOptionalInt(form.noOfCuts || "")
                    const inputWeight =
                      form.roll?.netweight != null && form.roll.netweight !== ""
                        ? Number(form.roll.netweight)
                        : undefined
                    const printOperatorName = (form.operatorName || "").trim()
                    const printShift = (form.shift || "").trim()
                    if (!printOperatorName) {
                      setPrintingCreateChildMessage("Select print operator name.")
                      return
                    }
                    if (!printShift) {
                      setPrintingCreateChildMessage("Select shift.")
                      return
                    }
                    await updateJobCard(form.jobCardId, {
                      operatorName: printOperatorName,
                      shift: printShift,
                    })
                    const createdRoll = await addPrintedRoll(form.jobCardId, {
                      itemId: wo.itemId,
                      rollno: "",
                      size: form.size ? parseFloat(form.size) : undefined,
                      micron: form.micron ? parseFloat(form.micron) : undefined,
                      netweight: netweightValue,
                      meter: roundedMeterValue,
                      grossweight: netweightValue,
                      wastage: wastageValue,
                      plainWastage: plainWastageValue ?? undefined,
                      printedWastage: printedWastageValue ?? undefined,
                      inkGsm: inkGsmValue ?? undefined,
                      inkGsmByInkWt: inkGsmByInkWtValue ?? undefined,
                      noOfTag: noOfTagValue,
                      noOfCuts: noOfCutsValue,
                      operatorName: printOperatorName || undefined,
                      remark: (form.remark || "").trim() || undefined,
                      shift: printShift,
                      gradeId: form.parent.gradeId,
                      parentRollIds: parentIds,
                      parentBalanceWeights,
                      parentSemiConsumed,
                      weightAtTime: netweightValue,
                      balanceWeight: semiConsumed ? undefined : (balanceValue ?? undefined),
                      semiConsumed,
                    })
                    const producedSequence = printingChildRollsFromDb.length + 1
                    const createdBarcode = createdRoll.barcode || ""
                    const displayRollNo = createdBarcode
                      ? `${producedSequence} - ${createdBarcode}`
                      : String(producedSequence)
                    getRollsStockByWorkOrder(wo.id, "wip_printed").then(setPrintingChildRollsFromDb)
                    if (wipPrintingTemplate) {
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
                          operatorName: printOperatorName,
                          shift: printShift,
                        },
                        roll: {
                          id: createdRoll.id,
                          barcode: createdBarcode,
                          sequence: producedSequence,
                          displayRollNo,
                          createdAt: newRollCreatedAt(),
                          inputWeight,
                          noOfTag: noOfTagValue,
                          noOfCuts: noOfCutsValue,
                          remark: (form.remark || "").trim(),
                          size: form.size ? parseFloat(form.size) : undefined,
                          micron: form.micron ? parseFloat(form.micron) : undefined,
                          netweight: netweightValue,
                          meter: roundedMeterValue,
                          grossweight: netweightValue,
                          wastage: wastageValue,
                          plainWastage: plainWastageValue,
                          printedWastage: printedWastageValue,
                          inkGsm: inkGsmValue,
                          inkGsmByInkWt: inkGsmByInkWtValue,
                          itemName: wo.itemName ?? null,
                        },
                      }
                      const job = await createPrintJob({
                        name: `WIP Printing - ${form.jobCardNumber}`,
                        template_id: wipPrintingTemplate.id,
                        data: printData,
                        copies: 1,
                      })
                      setPrintingPrintStatus("printing")
                      let pollCount = 0
                      const maxPolls = 30
                      const pollInterval = setInterval(async () => {
                        pollCount++
                        try {
                          const updatedJob = await getPrintJob(job.id)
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
                    if (semiConsumed) {
                      setPrintingFormCommittedForRollId(null)
                      setPrintingAddRollForm((prev: any) =>
                        prev && prev.roll.id === form.roll.id
                          ? {
                              ...prev,
                              netweight: "",
                              meter: "",
                              wastage: "0",
                              plainWastage: "0",
                              printedWastage: "0",
                              inkGsm: "",
                              noOfTag: "",
                              noOfCuts: "",
                              remark: "",
                              balanceweight: "",
                              semiConsumed: false,
                            }
                          : prev
                      )
                      setPrintingCreateChildMessage("Printed roll created. Loaded roll kept on the machine.")
                    } else {
                      setPrintingFormCommittedForRollId(form.roll.id)
                    }
                    setPrintingRollsRefreshKey((key: number) => key + 1)
                    setPrintingConsumedRefreshKey((key) => key + 1)
                  } catch {
                    setPrintingCreateChildMessage("Failed to add roll, record movement, or print label.")
                  } finally {
                    setPrintingCreateChildLoading(false)
                  }
                }
              }}
            >
              <Printer className="h-4 w-4" />
              Print
            </Button>
          </div>
        )}
        {!printingRollsLoading &&
          !printingChildRollsLoading &&
          printingLoadedRolls.length === 0 &&
          printingChildRollsFromDb.length > 0 &&
          printingSelectedWo && (
          <div className="ml-auto">
            <Button
              type="button"
              variant="default"
              size="sm"
              className="gap-2"
              disabled={printingCreateChildLoading}
              onClick={async () => {
                const wo = printingSelectedWo
                if (!wo) return
                if (!window.confirm("Are you sure you want to finish this work order?")) return
                try {
                  setPrintingCreateChildLoading(true)
                  setPrintingCreateChildMessage(null)
                  await updateWorkOrder(wo.id, { status: "printed" })
                  setPrintingCreateChildMessage("Work order marked as printed.")
                  setPrintingWorkOrders((prev: any[]) =>
                    prev.map((row) => (row.id === wo.id ? { ...row, status: "printed" } : row))
                  )
                  setPrintingTracks((prev: Record<number, WorkOrderTrack>) => {
                    const track = prev?.[wo.id]
                    if (!track) return prev ?? {}
                    return {
                      ...prev,
                      [wo.id]: {
                        ...track,
                        stages: track.stages.map((stage) =>
                          stage.operation === "Printing" ? { ...stage, state: "completed" as const } : stage
                        ),
                      },
                    }
                  })
                  setPrintingSelectedWo(null)
                } catch {
                  setPrintingCreateChildMessage("Failed to finish work order.")
                } finally {
                  setPrintingCreateChildLoading(false)
                }
              }}
            >
              <CheckCircle className="h-4 w-4" />
              Finish WO
            </Button>
          </div>
        )}
        {printingCreateChildMessage && (
          <p className="text-xs text-gray-600 dark:text-gray-400">{printingCreateChildMessage}</p>
        )}
      </div>
    </div>
  ) : (
    <>
      <div className="flex justify-end mb-3">
        <Button onClick={() => setIsAddWorkOrderOpen(true)} size="sm">
          <Plus className="h-4 w-4" />
          <span className="hidden sm:inline">Add Work Order</span>
        </Button>
      </div>
      {printingLoading ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">Loading…</p>
      ) : printingError ? (
        <p className="text-sm text-red-600 dark:text-red-400">{printingError}</p>
      ) : printingWorkOrders.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">No work orders found.</p>
      ) : (
        <DataTable
          columns={floorWorkOrderColumns}
          data={printingWorkOrders}
          getRowId={(row) => String(row.id)}
          onRowClick={(wo) => setPrintingSelectedWo(wo)}
          scrollable
          scrollHeight="65vh"
          showSelectionSummary={false}
        />
      )}
      <WorkOrderCreateDialog
        open={isAddWorkOrderOpen}
        onOpenChange={setIsAddWorkOrderOpen}
        onCreated={(newWorkOrder) => {
          setPrintingWorkOrders((prev: any[]) => [newWorkOrder, ...prev])
        }}
      />
    </>
  )}
    <CloseWithoutOutputDialog
      target={printingConsumeTarget}
      saving={printingCreateChildLoading}
      onOpenChange={(open) => {
        if (!open) setPrintingConsumeTarget(null)
      }}
      onConfirm={handlePrintingConsume}
    />
    <Dialog open={Boolean(printingProducedEditRoll)} onOpenChange={(open) => { if (!open) setPrintingProducedEditRoll(null) }}>
      <DialogContent className={producedRollEditDialogClassName}>
        <DialogHeader>
          <DialogTitle>Edit produced roll</DialogTitle>
          <DialogDescription>Update output fields and leftover balance weight.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <ProducedRollEditField label="Size">
            <NonNegativeDecimalInput
              className={producedRollEditInputClassName}
              value={printingEditForm.size}
              onValueChange={(size) => setPrintingEditForm((prev) => ({ ...prev, size }))}
            />
          </ProducedRollEditField>
          <ProducedRollEditField label="Micron">
            <NonNegativeDecimalInput
              className={producedRollEditInputClassName}
              value={printingEditForm.micron}
              onValueChange={(micron) => setPrintingEditForm((prev) => ({ ...prev, micron }))}
            />
          </ProducedRollEditField>
          <ProducedRollEditField label="Output weight (kg)">
            <NonNegativeDecimalInput
              className={producedRollEditInputClassName}
              value={printingEditForm.netweight}
              onValueChange={(netweight) => setPrintingEditForm((prev) => ({ ...prev, netweight }))}
            />
          </ProducedRollEditField>
          <ProducedRollEditField label="Meter">
            <NonNegativeDecimalInput
              className={producedRollEditInputClassName}
              value={printingEditForm.meter}
              onValueChange={(meter) => setPrintingEditForm((prev) => ({ ...prev, meter }))}
            />
          </ProducedRollEditField>
          <ProducedRollEditField label="Plain wastage (kg)">
            <NonNegativeDecimalInput
              className={producedRollEditInputClassName}
              value={printingEditForm.plainWastage}
              onValueChange={(plainWastage) => setPrintingEditForm((prev) => ({ ...prev, plainWastage }))}
            />
          </ProducedRollEditField>
          <ProducedRollEditField label="Printed wastage (kg)">
            <NonNegativeDecimalInput
              className={producedRollEditInputClassName}
              value={printingEditForm.printedWastage}
              onValueChange={(printedWastage) => setPrintingEditForm((prev) => ({ ...prev, printedWastage }))}
            />
          </ProducedRollEditField>
          <ProducedRollEditField label="Ink gsm">
            <NonNegativeDecimalInput
              className={producedRollEditInputClassName}
              value={printingEditForm.inkGsm}
              onValueChange={(inkGsm) => setPrintingEditForm((prev) => ({ ...prev, inkGsm }))}
            />
          </ProducedRollEditField>
          <ProducedRollEditField label="No of cuts">
            <Input
              type="number"
              min={0}
              step="1"
              className={producedRollEditInputClassName}
              value={printingEditForm.noOfCuts}
              onChange={(e) => setPrintingEditForm((prev) => ({ ...prev, noOfCuts: e.target.value }))}
            />
          </ProducedRollEditField>
          <ProducedRollEditField label="No of tag">
            <Input
              type="number"
              min={0}
              step="1"
              className={producedRollEditInputClassName}
              value={printingEditForm.noOfTag}
              onChange={(e) => setPrintingEditForm((prev) => ({ ...prev, noOfTag: e.target.value }))}
            />
          </ProducedRollEditField>
          <ProducedRollEditField label="Reason of tag">
            <Input
              type="text"
              className={producedRollEditInputClassName}
              value={printingEditForm.remark}
              onChange={(e) => setPrintingEditForm((prev) => ({ ...prev, remark: e.target.value }))}
            />
          </ProducedRollEditField>
          <ProducedRollEditField label="Balance weight (kg)">
            <NonNegativeDecimalInput
              className={producedRollEditInputClassName}
              value={printingEditForm.balanceweight}
              onValueChange={(balanceweight) => setPrintingEditForm((prev) => ({ ...prev, balanceweight }))}
            />
          </ProducedRollEditField>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setPrintingProducedEditRoll(null)}>
            Cancel
          </Button>
          <Button type="button" disabled={printingEditSaving} onClick={() => void handleSavePrintingProducedEdit()}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  )
}

