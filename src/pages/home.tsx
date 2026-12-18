import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react"
import { type ColumnDef } from "@tanstack/react-table"
import { ArrowLeft } from "lucide-react"
import { useNavigate } from "react-router-dom"

import { useSidebar } from "@/components/ui/sidebar"
import { ColumnHeader } from "@/components/column-header"
import { getRollsStockColumns, includesStringFilterFn, type RollsStockRow } from "@/components/columns/rolls-stock-columns"
import { Button } from "@/components/ui/button"
import { useAuth } from "@/contexts/AuthContext"
import {
  addEclRoll,
  addInspectionRoll,
  addLaminationRoll,
  addPrintedRoll,
  consumeSlittingRoll,
  createJobCard,
  deleteProducedRoll,
  getAllJobCards,
  getCurrentRoll,
  getLoadedRolls,
  jobCardApiErrorMessage,
  scanRoll,
  unloadRoll,
  type CurrentRoll,
} from "@/lib/job-card-api"
import {
  getAllWorkOrders,
  getFloorAvailability,
  getWorkOrderTracks,
  isTrackFullyComplete,
  skipWorkOrderOperation,
  updateWorkOrder,
  type WorkOrderTrack,
} from "@/lib/work-order-api"
import type { WorkOrderMaster } from "@/components/columns/work-order-columns"
import { getItemBom, specsFromFgBom } from "@/lib/item-api"
import { formatRollCreatedAt } from "@/lib/roll-created-at"
import {
  allowedWipStagesForDept,
  isAllowedWipStage,
  isOperationSkipped,
  slittingParentStage,
  wipStageLabel,
  type FloorSkipOperation,
} from "@/lib/wo-flow"
import {
  getRollsStockById,
  updateRollsStock,
  getRollsStockByParentIds,
  getRollsStockByWorkOrder,
  getRollByBarcode,
  getWorkOrderByRollBarcode,
  getEveryRollsStock,
} from "@/lib/rolls-stock-api"
import { getAllMachines } from "@/lib/machine-api"
import { getAllOperators } from "@/lib/operator-api"
import { getAllTemplates, type TemplateMaster } from "@/lib/template-api"
import { createPrintJob, getPrintJob } from "@/lib/print-job-api"
import { formatWeightWithMeter } from "@/lib/film-calc"
import { FloorDepartmentGrid } from "./home/components/FloorDepartmentGrid"
import { FloorShell } from "./home/components/FloorShell"
import { GeneralDashboard } from "./home/components/GeneralDashboard"
import { StockDashboard } from "./home/components/StockDashboard"
import { floorDepartmentBlocks, type FloorDepartmentId } from "./home/constants"
import {
  readDepartmentForm,
  readFloorView,
  readSelectedWorkOrderIds,
  withFreshLoadedRoll,
  writeFloorDrafts,
} from "./home/floor/floor-form-draft"
import { EclPanel } from "./home/floor/ecl/EclPanel"
import { InspectionPanel } from "./home/floor/inspection/InspectionPanel"
import { LaminationPanel } from "./home/floor/lamination/LaminationPanel"
import { PrintingPanel } from "./home/floor/printing/PrintingPanel"
import {
  isProducedRollLocked,
  PRODUCED_ROLL_DELETE_CONFIRM,
  ProducedRollRowActions,
} from "./home/floor/produced-roll-actions"
import { CoilPanel } from "./home/floor/coil/CoilPanel"
import { DispatchPanel } from "./home/floor/dispatch/DispatchPanel"
import { SlittingPanel } from "./home/floor/slitting/SlittingPanel"
import { usePrinterStatus } from "./home/hooks/usePrinterStatus"
import { useRoleFlags } from "./home/hooks/useRoleFlags"
import { useScaleConnection } from "./home/hooks/useScaleConnection"
import WorkOrder from "./work-order"

function isRmFilmStage(stage: string | null | undefined) {
  const s = (stage ?? "").toLowerCase().replace(/-/g, "_")
  return s === "virgin_rm" || s === "rm_balance"
}

function rmFilmStageLabel(stage: string | null | undefined) {
  const s = (stage ?? "").toLowerCase().replace(/-/g, "_")
  if (s === "rm_balance") return "RM Balance"
  if (s === "virgin_rm") return "RM Virgin"
  return stage || "—"
}

async function fetchAvailableRmFilmRolls() {
  const results = await Promise.allSettled([
    getEveryRollsStock(false, "virgin_rm"),
    getEveryRollsStock(false, "rm_balance"),
  ])
  const rolls = results.flatMap((result) => (result.status === "fulfilled" ? result.value : []))
  return rolls.filter((r) => !r.consumed && !r.issued)
}

async function fetchAvailableWipRollsForWorkOrder(workOrderId: number, stages: string[]) {
  const byId = new Map<number, RollsStockRow>()
  for (const stage of [...new Set(stages)]) {
    const produced = (await getRollsStockByWorkOrder(workOrderId, stage)) as RollsStockRow[]
    for (const roll of produced) byId.set(roll.id, roll)
    let frontier = produced.map((r) => r.id)
    while (frontier.length > 0) {
      const children = (await getRollsStockByParentIds(frontier, stage)) as RollsStockRow[]
      const next: number[] = []
      for (const child of children) {
        if (!byId.has(child.id)) {
          byId.set(child.id, child)
          next.push(child.id)
        }
      }
      frontier = next
    }
  }
  return [...byId.values()].filter((r) => !r.consumed && !r.issued)
}

async function finalGsmForItems(itemIds: number[]) {
  const unique = [...new Set(itemIds)]
  const entries = await Promise.all(
    unique.map(async (itemId) => {
      try {
        const total = Number(specsFromFgBom(await getItemBom(itemId)).totalGsm)
        return [itemId, Number.isFinite(total) && total > 0 ? total : null] as const
      } catch {
        return [itemId, null] as const
      }
    })
  )
  return new Map(entries)
}

async function fetchRollsReadyForSlitting(workOrders: WorkOrderMaster[]) {
  const targets = workOrders.flatMap((wo) => {
    if (wo.status === "completed" || wo.status === "cancelled") return []
    const stage = slittingParentStage(wo.skippedOperations, wo.itemRouting)
    return stage ? [{ id: wo.id, itemId: wo.itemId ?? null, stage }] : []
  })
  const gsmByItem = await finalGsmForItems(
    targets.flatMap((target) => (target.itemId != null ? [target.itemId] : []))
  )
  const batches = await Promise.all(
    targets.map(async ({ id, itemId, stage }) => {
      const rolls = await fetchAvailableWipRollsForWorkOrder(id, [stage])
      const finalGsm = itemId != null ? gsmByItem.get(itemId) ?? null : null
      return rolls.map((roll) => ({ ...roll, finalGsm }))
    })
  )
  const byId = new Map<number, RollsStockRow>()
  for (const rolls of batches) {
    for (const roll of rolls) byId.set(roll.id, roll)
  }
  return [...byId.values()]
}

async function workOrdersWithSlittingNext() {
  const [allWos, availability] = await Promise.all([
    getAllWorkOrders(0, 500),
    getFloorAvailability("Slitting"),
  ])
  const stagesByWo = new Map(availability.available.map((row) => [row.workOrderId, new Set(row.stages)]))
  return allWos.filter((wo) => {
    if (wo.status === "completed" || wo.status === "cancelled") return false
    const stage = slittingParentStage(wo.skippedOperations, wo.itemRouting)
    return Boolean(stage && stagesByWo.get(wo.id)?.has(stage))
  })
}

async function loadSlittingWorkOrders() {
  const [allWos, availability] = await Promise.all([
    getAllWorkOrders(0, 500),
    getFloorAvailability("Slitting"),
  ])
  const stagesByWo = new Map(availability.available.map((row) => [row.workOrderId, new Set(row.stages)]))
  const loaded = new Set(availability.loadedWorkOrderIds)
  return allWos.filter((wo) => {
    if (wo.status === "completed" || wo.status === "cancelled") return false
    if (isOperationSkipped(wo.skippedOperations, "Slitting")) return false
    if (loaded.has(wo.id)) return true
    const stage = slittingParentStage(wo.skippedOperations, wo.itemRouting)
    return Boolean(stage && stagesByWo.get(wo.id)?.has(stage))
  })
}

async function loadVisibleDepartmentWorkOrders(operation: FloorSkipOperation) {
  const [availability, allWos] = await Promise.all([
    getFloorAvailability(operation),
    getAllWorkOrders(0, 500),
  ])
  const stagesByWo = new Map<number, Set<string>>()
  for (const row of availability.available) {
    stagesByWo.set(row.workOrderId, new Set(row.stages))
  }
  return filterDepartmentWorkOrders(
    allWos,
    operation,
    stagesByWo,
    new Set(availability.loadedWorkOrderIds)
  )
}

function filterDepartmentWorkOrders(
  allWos: WorkOrderMaster[],
  operation: FloorSkipOperation,
  stagesByWo: Map<number, Set<string>>,
  loadedWorkOrderIds: Set<number>
): WorkOrderMaster[] {
  return allWos.filter((wo) => {
    if (wo.status === "completed" || wo.status === "cancelled") return false
    if (isOperationSkipped(wo.skippedOperations, operation)) return false
    if (loadedWorkOrderIds.has(wo.id)) return true
    const allowed = allowedWipStagesForDept(operation, wo.skippedOperations)
    const have = stagesByWo.get(wo.id)
    return allowed.some((stage) => have?.has(stage))
  })
}

export default function Home() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const { state: sidebarState, isMobile } = useSidebar()
  const { isStockUser, isPrintingUser, isFloorUser } = useRoleFlags(user)
  const {
    printerName,
    printerAvailable,
    websocketConnected,
    needsConnect,
    connecting,
    printers,
    selectPrinter,
    connectPrinter,
  } = usePrinterStatus(isFloorUser)
  const {
    scaleWeight,
    scaleWeightError,
  } = useScaleConnection(isFloorUser)
  const [floorView, setFloorView] = useState<FloorDepartmentId | null>(() => readFloorView())
  const [homeDispatchOpen, setHomeDispatchOpen] = useState(false)
  const pendingWorkOrderIds = useRef(readSelectedWorkOrderIds())
  const selectedWorkOrderIdRef = useRef<Partial<Record<FloorDepartmentId, number | null>>>({})
  const [printingWorkOrders, setPrintingWorkOrders] = useState<WorkOrderMaster[]>([])
  const [printingTracks, setPrintingTracks] = useState<Record<number, WorkOrderTrack>>({})
  const [printingListRefreshKey, setPrintingListRefreshKey] = useState(0)
  const printingListLoadedRef = useRef(false)
  const printingDetailWasOpenRef = useRef(false)
  const [printingLoading, setPrintingLoading] = useState(false)
  const [printingError, setPrintingError] = useState<string | null>(null)
  const [printingSelectedWo, setPrintingSelectedWo] = useState<WorkOrderMaster | null>(null)
  const [printingRollsRefreshKey, setPrintingRollsRefreshKey] = useState(0)
  const [printingRollsLoading, setPrintingRollsLoading] = useState(false)
  const [printingLoadedRolls, setPrintingLoadedRolls] = useState<
    { jobCardNumber: string; jobCardId: number; operatorName?: string; shift?: string; roll: CurrentRoll }[]
  >([])
  const [printingCreateChildLoading, setPrintingCreateChildLoading] = useState(false)
  const [printingCreateChildMessage, setPrintingCreateChildMessage] = useState<string | null>(null)
  const [printingAddRollForm, setPrintingAddRollForm] = useState(() =>
    readDepartmentForm<{
      jobCardNumber: string
      jobCardId: number
      roll: CurrentRoll
      parent: { gradeId?: number; density?: number | null }
      size: string
      micron: string
      netweight: string
      meter: string
      grossweight: string
      wastage: string
      plainWastage: string
      printedWastage: string
      inkGsm: string
      noOfTag: string
      noOfCuts: string
      remark: string
      operatorName: string
      shift: string
      balanceweight: string
      semiConsumed: boolean
    }>("printing")
  )
  const [, setPrintingAddRollEditingField] = useState<
    null | "netweight" | "grossweight"
  >(null)
  const [printingFormCommittedForRollId, setPrintingFormCommittedForRollId] = useState<number | null>(null)
  const [printingChildRollsFromDb, setPrintingChildRollsFromDb] = useState<
    Awaited<ReturnType<typeof getRollsStockByParentIds>>
  >([])
  const [printingChildRollsLoading, setPrintingChildRollsLoading] = useState(false)
  const [printingProducedEditRoll, setPrintingProducedEditRoll] = useState<any>(null)
  const [wipPrintingTemplate, setWipPrintingTemplate] = useState<TemplateMaster | null>(null)
  const [wipInspectionTemplate, setWipInspectionTemplate] = useState<TemplateMaster | null>(null)
  const [printingPrintStatus, setPrintingPrintStatus] = useState<"idle" | "printing" | "done">("idle")
  const [floorPrintingBarcode, setFloorPrintingBarcode] = useState("")
  const [floorPrintingBarcodeError, setFloorPrintingBarcodeError] = useState<string | null>(null)
  const [floorPrintingBarcodeChecking, setFloorPrintingBarcodeChecking] = useState(false)
  const [floorPrintingRmPickerOpen, setFloorPrintingRmPickerOpen] = useState(false)
  const [floorPrintingRmRolls, setFloorPrintingRmRolls] = useState<RollsStockRow[]>([])
  const [floorPrintingRmRollsLoading, setFloorPrintingRmRollsLoading] = useState(false)
  const [floorPrintingRmRollsError, setFloorPrintingRmRollsError] = useState<string | null>(null)

  const floorPrintingRmStockColumns = useMemo(
    () => [
      ...getRollsStockColumns({ variant: "rm" }),
      {
        accessorKey: "stage",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Warehouse" column={column} placeholder="Filter warehouse..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-sm">{rmFilmStageLabel(row.original.stage)}</div>
        ),
        filterFn: includesStringFilterFn,
      },
      {
        accessorKey: "barcode",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Barcode" column={column} placeholder="Filter barcode..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-sm font-mono">{row.original.barcode || "-"}</div>
        ),
      },
    ],
    []
  )

  // Floor Inspection (mirror of Floor Printing)
  const [inspectionWorkOrders, setInspectionWorkOrders] = useState<WorkOrderMaster[]>([])
  const [inspectionLoading, setInspectionLoading] = useState(false)
  const [inspectionError, setInspectionError] = useState<string | null>(null)
  const [inspectionSelectedWo, setInspectionSelectedWo] = useState<WorkOrderMaster | null>(null)
  const [inspectionRollsRefreshKey, setInspectionRollsRefreshKey] = useState(0)
  const [inspectionRollsLoading, setInspectionRollsLoading] = useState(false)
  const [inspectionLoadedRolls, setInspectionLoadedRolls] = useState<
    { jobCardNumber: string; jobCardId: number; roll: CurrentRoll; operatorName?: string; shift?: string }[]
  >([])
  const [inspectionCreateChildLoading, setInspectionCreateChildLoading] = useState(false)
  const [inspectionCreateChildMessage, setInspectionCreateChildMessage] = useState<string | null>(null)
  const [inspectionAddRollForm, setInspectionAddRollForm] = useState(() =>
    readDepartmentForm<{
      jobCardNumber: string
      jobCardId: number
      roll: CurrentRoll
      parent: {
        gradeId?: number
        operatorName?: string | null
        noOfCuts?: number | null
        noOfTag?: number | null
        netweight?: number | null
      }
      size: string
      micron: string
      netweight: string
      wastage: string
      wastageReason: string
      noOfTag: string
      noOfCuts: string
      operatorName: string
      shift: string
      remark: string
      balanceweight: string
      semiConsumed: boolean
    }>("inspection")
  )
  const [inspectionAddRollEditingField, setInspectionAddRollEditingField] = useState<
    null | "netweight" | "grossweight"
  >(null)
  const [inspectionFormCommittedForRollId, setInspectionFormCommittedForRollId] = useState<number | null>(null)
  const [inspectionChildRollsFromDb, setInspectionChildRollsFromDb] = useState<
    Awaited<ReturnType<typeof getRollsStockByParentIds>>
  >([])
  const [inspectionChildRollsLoading, setInspectionChildRollsLoading] = useState(false)
  /** Floor Inspection list: scan roll barcode to open that work order (same role/dept as floor dashboard). */
  const [floorInspectionBarcode, setFloorInspectionBarcode] = useState("")
  const [floorInspectionBarcodeError, setFloorInspectionBarcodeError] = useState<string | null>(null)
  const [floorInspectionBarcodeChecking, setFloorInspectionBarcodeChecking] = useState(false)
  const [floorInspectionWipPickerOpen, setFloorInspectionWipPickerOpen] = useState(false)
  const [floorInspectionWipRolls, setFloorInspectionWipRolls] = useState<RollsStockRow[]>([])
  const [floorInspectionWipRollsLoading, setFloorInspectionWipRollsLoading] = useState(false)
  const [floorInspectionWipRollsError, setFloorInspectionWipRollsError] = useState<string | null>(null)

  const floorInspectionWipStockColumns = useMemo(
    () => [
      ...getRollsStockColumns({ variant: "wip" }),
      {
        accessorKey: "barcode",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Barcode" column={column} placeholder="Filter barcode..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-sm font-mono">{row.original.barcode || "-"}</div>
        ),
      },
    ],
    []
  )

  const handlePrintingProducedRollReprint = async (r: any) => {
    const wo = printingSelectedWo
    if (!wo || !wipPrintingTemplate) return
    try {
      setPrintingCreateChildLoading(true)
      const sortedProduced = [...printingChildRollsFromDb].sort((a: any, b: any) => {
        const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0
        const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0
        if (aTime !== bTime) return aTime - bTime
        return Number(a.id || 0) - Number(b.id || 0)
      })
      const sequenceIndex = sortedProduced.findIndex((row: any) => row.id === r.id)
      const producedSequence = sequenceIndex >= 0 ? sequenceIndex + 1 : sortedProduced.length
      const barcode = r.barcode || ""
      const displayRollNo = barcode ? `${producedSequence} - ${barcode}` : String(producedSequence)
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
        },
        roll: {
          id: r.id,
          createdAt: formatRollCreatedAt(r.createdAt),
          barcode,
          sequence: producedSequence,
          displayRollNo,
          inputWeight: r.parentNetweight,
          noOfTag: r.noOfTag,
          noOfCuts: r.noOfCuts,
          remark: r.remark ?? "",
          size: r.size,
          micron: r.micron,
          netweight: r.netweight,
          meter: r.meter,
          grossweight: r.grossweight,
          inkGsm: r.inkGsm,
          inkGsmByInkWt: r.inkGsmByInkWt,
          itemName: wo.itemName ?? r.itemName ?? null,
        },
      }
      const job = await createPrintJob({
        name: `WIP Printing Reprint - ${wo.woNumber} - ${r.barcode || r.id}`,
        template_id: wipPrintingTemplate.id,
        data: printData,
        copies: 1,
      })
      setPrintingCreateChildMessage("Label reprint sent to printer.")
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
    } catch {
      setPrintingCreateChildMessage("Failed to send reprint to printer.")
    } finally {
      setPrintingCreateChildLoading(false)
    }
  }

  const refreshPrintingProducedRolls = () => {
    if (!printingSelectedWo) return
    getRollsStockByWorkOrder(printingSelectedWo.id, "wip_printed").then(setPrintingChildRollsFromDb)
    setPrintingRollsRefreshKey((key) => key + 1)
  }

  const handlePrintingProducedRollDelete = async (row: any) => {
    if (!window.confirm(PRODUCED_ROLL_DELETE_CONFIRM)) return
    try {
      setPrintingCreateChildLoading(true)
      await deleteProducedRoll(row.id)
      setPrintingCreateChildMessage("Produced roll deleted.")
      if (printingProducedEditRoll?.id === row.id) setPrintingProducedEditRoll(null)
      refreshPrintingProducedRolls()
    } catch (error) {
      setPrintingCreateChildMessage(jobCardApiErrorMessage(error, "Failed to delete produced roll."))
    } finally {
      setPrintingCreateChildLoading(false)
    }
  }

  const printingProducedRollColumns = [
      {
        accessorKey: "jobCardNumber",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Loaded job card" column={column} placeholder="Filter job card..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-xs">{row.original.jobCardNumber || "-"}</div>
        ),
        filterFn: includesStringFilterFn,
      },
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
        accessorKey: "meter",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Meter" column={column} placeholder="Filter meter..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-xs">
            {row.original.meter != null && Number(row.original.meter) > 0
              ? Math.round(Number(row.original.meter))
              : "-"}
          </div>
        ),
        filterFn: includesStringFilterFn,
      },
      {
        accessorKey: "plainWastage",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Plain wastage (kg)" column={column} placeholder="Filter plain wastage..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-xs">
            {row.original.plainWastage != null ? `${Number(row.original.plainWastage).toFixed(2)} kg` : "-"}
          </div>
        ),
        filterFn: includesStringFilterFn,
      },
      {
        accessorKey: "printedWastage",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Printed wastage (kg)" column={column} placeholder="Filter printed wastage..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-xs">
            {row.original.printedWastage != null ? `${Number(row.original.printedWastage).toFixed(2)} kg` : "-"}
          </div>
        ),
        filterFn: includesStringFilterFn,
      },
      {
        accessorKey: "inkGsm",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Ink gsm" column={column} placeholder="Filter ink gsm..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-xs">
            {row.original.inkGsm != null ? String(row.original.inkGsm) : "-"}
          </div>
        ),
        filterFn: includesStringFilterFn,
      },
      {
        accessorKey: "inkGsmByInkWt",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Ink gsm (by ink wt)" column={column} placeholder="Filter ink gsm by ink wt..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-xs">
            {row.original.inkGsmByInkWt != null ? String(row.original.inkGsmByInkWt) : "-"}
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
        id: "actions",
        header: () => <div className="text-left">Actions</div>,
        cell: ({ row }: { row: any }) => (
          <ProducedRollRowActions
            reprintDisabled={!wipPrintingTemplate || printingCreateChildLoading}
            mutateDisabled={printingCreateChildLoading || isProducedRollLocked(row.original)}
            onReprint={() => handlePrintingProducedRollReprint(row.original)}
            onEdit={() => setPrintingProducedEditRoll(row.original)}
            onDelete={() => void handlePrintingProducedRollDelete(row.original)}
          />
        ),
      },
    ]

  const printingProducedTotals = useMemo(() => {
    return printingChildRollsFromDb.reduce(
      (acc, row) => {
        acc.rollCount += 1
        acc.netWeight += Number(row.netweight || 0)
        acc.plainWastage += Number(row.plainWastage || 0)
        acc.printedWastage += Number(row.printedWastage || 0)
        return acc
      },
      { rollCount: 0, netWeight: 0, plainWastage: 0, printedWastage: 0 }
    )
  }, [printingChildRollsFromDb])

  // Floor ECL (mirror of Inspection)
  const [eclWorkOrders, setEclWorkOrders] = useState<WorkOrderMaster[]>([])
  const [eclLoading, setEclLoading] = useState(false)
  const [eclError, setEclError] = useState<string | null>(null)
  const [eclSelectedWo, setEclSelectedWo] = useState<WorkOrderMaster | null>(null)
  const [eclRollsLoading, setEclRollsLoading] = useState(false)
  const [eclLoadedRolls, setEclLoadedRolls] = useState<
    { jobCardNumber: string; jobCardId: number; roll: CurrentRoll }[]
  >([])
  const [eclCreateChildLoading, setEclCreateChildLoading] = useState(false)
  const [eclCreateChildMessage, setEclCreateChildMessage] = useState<string | null>(null)
  const [eclAddRollForm, setEclAddRollForm] = useState(() =>
    readDepartmentForm<{
      jobCardNumber: string
      jobCardId: number
      roll: CurrentRoll
      parent: { gradeId?: number }
      size: string
      micron: string
      netweight: string
      extrusionKg: string
      trimWastage: string
      lumpsWastage: string
      eclOutputWastage: string
      wipWastage: string
      rmWastage: string
      wipBalance: string
      rmBalance: string
      wipSemiConsumed: boolean
      rmSemiConsumed: boolean
      operatorName: string
      shift: string
      remark: string
    }>("ecl")
  )
  const [eclFormCommittedForRollId, setEclFormCommittedForRollId] = useState<number | null>(null)
  const [eclRollsRefreshKey, setEclRollsRefreshKey] = useState(0)
  const [eclAddRollEditingField, setEclAddRollEditingField] = useState<
    null | "netweight" | "grossweight"
  >(null)
  const [eclChildRollsFromDb, setEclChildRollsFromDb] = useState<
    Awaited<ReturnType<typeof getRollsStockByParentIds>>
  >([])
  const [eclChildRollsLoading, setEclChildRollsLoading] = useState(false)
  const [floorEclBarcode, setFloorEclBarcode] = useState("")
  const [floorEclBarcodeError, setFloorEclBarcodeError] = useState<string | null>(null)
  const [floorEclBarcodeChecking, setFloorEclBarcodeChecking] = useState(false)
  const [floorEclWipPickerOpen, setFloorEclWipPickerOpen] = useState(false)
  const [floorEclWipRolls, setFloorEclWipRolls] = useState<RollsStockRow[]>([])
  const [floorEclWipRollsLoading, setFloorEclWipRollsLoading] = useState(false)
  const [floorEclWipRollsError, setFloorEclWipRollsError] = useState<string | null>(null)
  const [floorEclRmPickerOpen, setFloorEclRmPickerOpen] = useState(false)
  const [floorEclRmRolls, setFloorEclRmRolls] = useState<RollsStockRow[]>([])
  const [floorEclRmRollsLoading, setFloorEclRmRollsLoading] = useState(false)
  const [floorEclRmRollsError, setFloorEclRmRollsError] = useState<string | null>(null)
  const [floorEclDetailWipBarcode, setFloorEclDetailWipBarcode] = useState("")
  const [floorEclDetailRmBarcode, setFloorEclDetailRmBarcode] = useState("")

  const floorEclWipStockColumns = useMemo(
    () => [
      ...getRollsStockColumns({ variant: "wip" }),
      {
        accessorKey: "stage",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Stage" column={column} placeholder="Filter stage..." />
        ),
        cell: ({ row }: { row: any }) => {
          const stage = (row.original.stage ?? "").toLowerCase()
          if (stage === "wip_printed" || stage === "wip-printing") return "WIP Printing"
          if (stage === "wip_inspection" || stage === "wip-inspection") return "WIP Inspection"
          return row.original.stage || "—"
        },
        filterFn: includesStringFilterFn,
      },
      {
        accessorKey: "barcode",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Barcode" column={column} placeholder="Filter barcode..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-sm font-mono">{row.original.barcode || "-"}</div>
        ),
      },
    ],
    []
  )

  const floorEclRmStockColumns = useMemo(
    () => [
      ...getRollsStockColumns({ variant: "rm" }),
      {
        accessorKey: "stage",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Warehouse" column={column} placeholder="Filter warehouse..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-sm">{rmFilmStageLabel(row.original.stage)}</div>
        ),
        filterFn: includesStringFilterFn,
      },
      {
        accessorKey: "barcode",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Barcode" column={column} placeholder="Filter barcode..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-sm font-mono">{row.original.barcode || "-"}</div>
        ),
      },
    ],
    []
  )

  const isEclWipParentStage = (stage: string | null | undefined) => {
    const s = (stage ?? "").toLowerCase()
    return (
      s === "wip_printed" ||
      s === "wip-printing" ||
      s === "wip_inspection" ||
      s === "wip-inspection"
    )
  }

  const isEclRmParentStage = (stage: string | null | undefined) => isRmFilmStage(stage)

  const getEclParentRole = (stage: string | null | undefined): "wip" | "rm" | null => {
    if (isEclWipParentStage(stage)) return "wip"
    if (isEclRmParentStage(stage)) return "rm"
    return null
  }

  // Floor Lamination (mirror of ECL dual-parent)
  const [laminationWorkOrders, setLaminationWorkOrders] = useState<WorkOrderMaster[]>([])
  const [laminationLoading, setLaminationLoading] = useState(false)
  const [laminationError, setLaminationError] = useState<string | null>(null)
  const [laminationSelectedWo, setLaminationSelectedWo] = useState<WorkOrderMaster | null>(null)
  const [laminationRollsLoading, setLaminationRollsLoading] = useState(false)
  const [laminationLoadedRolls, setLaminationLoadedRolls] = useState<
    { jobCardNumber: string; jobCardId: number; roll: CurrentRoll }[]
  >([])
  const [laminationCreateChildLoading, setLaminationCreateChildLoading] = useState(false)
  const [laminationCreateChildMessage, setLaminationCreateChildMessage] = useState<string | null>(null)
  const [laminationAddRollForm, setLaminationAddRollForm] = useState(() =>
    readDepartmentForm<{
      jobCardNumber: string
      jobCardId: number
      roll: CurrentRoll
      parent: { gradeId?: number }
      size: string
      micron: string
      netweight: string
      wipWastage: string
      rmWastage: string
      wipBalance: string
      rmBalance: string
      wipSemiConsumed: boolean
      rmSemiConsumed: boolean
      operatorName: string
      shift: string
      remark: string
      meter: string
      adhesiveOh: string
      adhesiveNco: string
      ohPercent: string
      gsm: string
      coatingGsm: string
      ply: string
    }>("lamination")
  )
  const [laminationFormCommittedForRollId, setLaminationFormCommittedForRollId] = useState<number | null>(null)
  const [laminationRollsRefreshKey, setLaminationRollsRefreshKey] = useState(0)
  const [laminationChildRollsFromDb, setLaminationChildRollsFromDb] = useState<
    Awaited<ReturnType<typeof getRollsStockByParentIds>>
  >([])
  const [laminationChildRollsLoading, setLaminationChildRollsLoading] = useState(false)
  const [floorLaminationBarcode, setFloorLaminationBarcode] = useState("")
  const [floorLaminationBarcodeError, setFloorLaminationBarcodeError] = useState<string | null>(null)
  const [floorLaminationBarcodeChecking, setFloorLaminationBarcodeChecking] = useState(false)
  const [floorLaminationWipPickerOpen, setFloorLaminationWipPickerOpen] = useState(false)
  const [floorLaminationWipRolls, setFloorLaminationWipRolls] = useState<RollsStockRow[]>([])
  const [floorLaminationWipRollsLoading, setFloorLaminationWipRollsLoading] = useState(false)
  const [floorLaminationWipRollsError, setFloorLaminationWipRollsError] = useState<string | null>(null)
  const [floorLaminationRmPickerOpen, setFloorLaminationRmPickerOpen] = useState(false)
  const [floorLaminationRmRolls, setFloorLaminationRmRolls] = useState<RollsStockRow[]>([])
  const [floorLaminationRmRollsLoading, setFloorLaminationRmRollsLoading] = useState(false)
  const [floorLaminationRmRollsError, setFloorLaminationRmRollsError] = useState<string | null>(null)
  const [floorLaminationDetailWipBarcode, setFloorLaminationDetailWipBarcode] = useState("")
  const [floorLaminationDetailRmBarcode, setFloorLaminationDetailRmBarcode] = useState("")

  const floorLaminationWipStockColumns = useMemo(
    () => [
      ...getRollsStockColumns({ variant: "wip" }),
      {
        accessorKey: "stage",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Stage" column={column} placeholder="Filter stage..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-sm">{wipStageLabel(row.original.stage)}</div>
        ),
        filterFn: includesStringFilterFn,
      },
      {
        accessorKey: "barcode",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Barcode" column={column} placeholder="Filter barcode..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-sm font-mono">{row.original.barcode || "-"}</div>
        ),
      },
    ],
    []
  )

  const floorLaminationRmStockColumns = useMemo(
    () => [
      ...getRollsStockColumns({ variant: "rm" }),
      {
        accessorKey: "stage",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Warehouse" column={column} placeholder="Filter warehouse..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-sm">{rmFilmStageLabel(row.original.stage)}</div>
        ),
        filterFn: includesStringFilterFn,
      },
      {
        accessorKey: "barcode",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Barcode" column={column} placeholder="Filter barcode..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-sm font-mono">{row.original.barcode || "-"}</div>
        ),
      },
    ],
    []
  )

  const isLaminationWipParentStage = (stage: string | null | undefined) => {
    const s = (stage ?? "").toLowerCase().replace(/-/g, "_")
    return (
      s === "wip_ecl" ||
      s === "wip_inspection" ||
      s === "wip_printed"
    )
  }

  const isLaminationRmParentStage = (stage: string | null | undefined) => isRmFilmStage(stage)

  const getLaminationParentRole = (stage: string | null | undefined): "wip" | "rm" | null => {
    if (isLaminationWipParentStage(stage)) return "wip"
    if (isLaminationRmParentStage(stage)) return "rm"
    return null
  }

  // Floor Slitting (one parent → many finished-goods children)
  const [slittingWorkOrders, setSlittingWorkOrders] = useState<WorkOrderMaster[]>([])
  const [slittingLoading, setSlittingLoading] = useState(false)
  const [slittingError, setSlittingError] = useState<string | null>(null)
  const [slittingSelectedWo, setSlittingSelectedWo] = useState<WorkOrderMaster | null>(null)
  const [slittingRollsLoading, setSlittingRollsLoading] = useState(false)
  const [slittingLoadedRolls, setSlittingLoadedRolls] = useState<
    { jobCardNumber: string; jobCardId: number; roll: CurrentRoll }[]
  >([])
  const [slittingCreateChildLoading, setSlittingCreateChildLoading] = useState(false)
  const [slittingCreateChildMessage, setSlittingCreateChildMessage] = useState<string | null>(null)
  const [slittingAddRollForm, setSlittingAddRollForm] = useState(() =>
    readDepartmentForm<{
      jobCardNumber: string
      jobCardId: number
      roll: CurrentRoll
      parent: { gradeId?: number }
      micron: string
      trimWastage: string
      wastage: string
      balanceweight: string
      operatorName?: string
      shift?: string
      machineId?: string
    }>("slitting")
  )
  const [slittingRollsRefreshKey, setSlittingRollsRefreshKey] = useState(0)
  const [slittingChildRollsFromDb, setSlittingChildRollsFromDb] = useState<
    Awaited<ReturnType<typeof getRollsStockByParentIds>>
  >([])
  const [slittingChildRollsLoading, setSlittingChildRollsLoading] = useState(false)
  const [floorSlittingBarcode, setFloorSlittingBarcode] = useState("")
  const [floorSlittingBarcodeError, setFloorSlittingBarcodeError] = useState<string | null>(null)
  const [floorSlittingBarcodeChecking, setFloorSlittingBarcodeChecking] = useState(false)
  const [floorSlittingParentPickerOpen, setFloorSlittingParentPickerOpen] = useState(false)
  const [floorSlittingParentRolls, setFloorSlittingParentRolls] = useState<RollsStockRow[]>([])
  const [floorSlittingParentRollsLoading, setFloorSlittingParentRollsLoading] = useState(false)
  const [floorSlittingParentRollsError, setFloorSlittingParentRollsError] = useState<string | null>(null)

  const floorSlittingParentStockColumns = useMemo(
    () => {
      const columns: ColumnDef<RollsStockRow>[] = [...getRollsStockColumns({ variant: "wip" })]
      const micronIndex = columns.findIndex(
        (column) => "accessorKey" in column && column.accessorKey === "micron"
      )
      const finalGsmColumn: ColumnDef<RollsStockRow> = {
        accessorKey: "finalGsm",
        header: ({ column }) => (
          <ColumnHeader title="Final GSM" column={column} placeholder="Filter final GSM..." />
        ),
        cell: ({ row }) => (
          <div className="text-sm">
            {row.original.finalGsm != null ? Number(row.original.finalGsm).toFixed(2) : "-"}
          </div>
        ),
        filterFn: includesStringFilterFn,
      }
      columns.splice(micronIndex >= 0 ? micronIndex + 1 : columns.length, 0, finalGsmColumn)
      return [
      ...columns,
      {
        accessorKey: "stage",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Stage" column={column} placeholder="Filter stage..." />
        ),
        cell: ({ row }: { row: any }) => {
          const stage = (row.original.stage ?? "").toLowerCase()
          if (stage === "wip_printed" || stage === "wip-printing") return "WIP Printing"
          if (stage === "wip_inspection" || stage === "wip-inspection") return "WIP Inspection"
          if (stage === "wip_ecl" || stage === "wip-ecl") return "WIP ECL"
          if (stage === "wip_lamination" || stage === "wip-lamination") return "WIP Lamination"
          return row.original.stage || "—"
        },
        filterFn: includesStringFilterFn,
      },
      {
        accessorKey: "barcode",
        header: ({ column }: { column: any }) => (
          <ColumnHeader title="Barcode" column={column} placeholder="Filter barcode..." />
        ),
        cell: ({ row }: { row: any }) => (
          <div className="text-sm font-mono">{row.original.barcode || "-"}</div>
        ),
      },
      ]
    },
    []
  )

  const isSlittingParentStage = (stage: string | null | undefined) => {
    const s = (stage ?? "").toLowerCase().replace(/-/g, "_")
    return (
      s === "wip_printed" ||
      s === "wip_inspection" ||
      s === "wip_ecl" ||
      s === "wip_lamination"
    )
  }

  const closeFloorInspectionWipPicker = () => {
    setFloorInspectionWipPickerOpen(false)
    setFloorInspectionWipRollsError(null)
    setFloorInspectionWipRolls([])
  }

  const applyFloorInspectionFromBarcode = async (
    barcodeRaw: string,
    options?: { closePicker?: boolean }
  ) => {
    const barcode = barcodeRaw.trim()
    const wo = inspectionSelectedWo
    if (!wo) return
    if (!barcode) {
      setFloorInspectionBarcodeError("Scan or enter a roll barcode first.")
      return
    }
    setFloorInspectionBarcodeError(null)
    setFloorInspectionBarcodeChecking(true)
    try {
      const roll = await getRollByBarcode(barcode)
      if (!roll) {
        setFloorInspectionBarcodeError("Roll not found for this barcode.")
        return
      }
      if (roll.consumed) {
        setFloorInspectionBarcodeError("This roll is already consumed.")
        return
      }
      const stage = (roll.stage ?? "").toLowerCase()
      const isWipPrinting = stage === "wip_printed" || stage === "wip-printing"
      if (!isWipPrinting) {
        setFloorInspectionBarcodeError(
          `Roll must be in WIP Printing stage. Current stage: ${roll.stage || "—"}`
        )
        return
      }
      const woInfo = await getWorkOrderByRollBarcode(barcode)
      if (!woInfo) {
        setFloorInspectionBarcodeError(
          "No work order linked to this roll (roll must come from a production job card)."
        )
        return
      }
      if (woInfo.workOrderId !== wo.id) {
        setFloorInspectionBarcodeError("This roll belongs to a different work order.")
        return
      }
      if (isOperationSkipped(wo.skippedOperations, "Inspection")) {
        setFloorInspectionBarcodeError("Inspection was skipped for this work order.")
        return
      }

      // Find an Inspection job card to load onto (prefer one with no current roll).
      const cards = await getAllJobCards(0, 50, wo.id, "Inspection")
      let targetCardId: number | null = null
      for (const card of cards) {
        try {
          const current = await getCurrentRoll(card.id)
          if (!current) {
            targetCardId = card.id
            break
          }
        } catch {
          // ignore and try next card
        }
      }
      if (targetCardId == null && cards.length > 0) {
        targetCardId = cards[0].id
      }

      // No Inspection job card yet — create one, then load the roll (same as Work Order scan flow).
      if (targetCardId == null) {
        const [operatorsList, machinesList] = await Promise.all([
          getAllOperators(0, 500),
          getAllMachines(0, 500),
        ])
        const inspectionMachine = machinesList.find(
          (m) => (m.operation ?? "").toLowerCase() === "inspection"
        )
        if (!inspectionMachine) {
          setFloorInspectionBarcodeError("No machine configured for Inspection operation.")
          return
        }
        const inspectionOperators = operatorsList.filter(
          (op) => (op.operation ?? "").toLowerCase() === "inspection"
        )
        const operatorName = inspectionOperators[0]?.operatorName?.trim() || ""
        const newJobCard = await createJobCard({
          jobCardNumber: "",
          workOrderId: wo.id,
          operation: "Inspection",
          machineId: inspectionMachine.id,
          operatorName,
          shift: "A",
        })
        targetCardId = newJobCard.id
      }

      await scanRoll(targetCardId, barcode)

      setFloorInspectionBarcode("")
      setInspectionCreateChildMessage("Roll loaded.")
      setInspectionRollsRefreshKey((key) => key + 1)
      if (options?.closePicker) closeFloorInspectionWipPicker()
    } catch (err: unknown) {
      const detail =
        (err as { response?: { data?: { detail?: string } }; message?: string })?.response?.data
          ?.detail ||
        (err as { message?: string })?.message ||
        "Could not load roll. Try again."
      setFloorInspectionBarcodeError(detail)
    } finally {
      setFloorInspectionBarcodeChecking(false)
    }
  }

  const handleFloorInspectionBarcodeSubmit = async () => {
    await applyFloorInspectionFromBarcode(floorInspectionBarcode)
  }

  const closeFloorEclWipPicker = () => {
    setFloorEclWipPickerOpen(false)
    setFloorEclWipRollsError(null)
    setFloorEclWipRolls([])
  }

  const closeFloorEclRmPicker = () => {
    setFloorEclRmPickerOpen(false)
    setFloorEclRmRollsError(null)
    setFloorEclRmRolls([])
  }

  const ensureEclJobCard = async (woId: number): Promise<{ id: number; jobCardNumber: string }> => {
    const cards = await getAllJobCards(0, 50, woId, "ECL")
    const cardInfos = await Promise.all(
      cards.map(async (card) => {
        try {
          const rolls = await getLoadedRolls(card.id)
          return { card, rolls }
        } catch {
          return { card, rolls: [] as CurrentRoll[] }
        }
      })
    )

    const hasRole = (rolls: CurrentRoll[], role: "wip" | "rm") =>
      rolls.some((r) => getEclParentRole(r.stage) === role)

    // Prefer a card that already has the complementary parent and is missing this load's pair room.
    // Callers pass preferred incomplete card via sorting below.
    const incompletePair = cardInfos.find(
      ({ rolls }) =>
        (hasRole(rolls, "wip") && !hasRole(rolls, "rm")) ||
        (!hasRole(rolls, "wip") && hasRole(rolls, "rm"))
    )
    if (incompletePair) return { id: incompletePair.card.id, jobCardNumber: incompletePair.card.jobCardNumber }

    const empty = cardInfos.find(({ rolls }) => rolls.length === 0)
    if (empty) return { id: empty.card.id, jobCardNumber: empty.card.jobCardNumber }

    if (cards.length > 0) {
      // All cards are full (both parents) — create a fresh card for the next pair
      const full = cardInfos.every(
        ({ rolls }) => hasRole(rolls, "wip") && hasRole(rolls, "rm")
      )
      if (!full) {
        return { id: cards[0].id, jobCardNumber: cards[0].jobCardNumber }
      }
    }

    const [operatorsList, machinesList] = await Promise.all([
      getAllOperators(0, 500),
      getAllMachines(0, 500),
    ])
    const eclMachine = machinesList.find((m) => (m.operation ?? "").toLowerCase() === "ecl")
    if (!eclMachine) {
      throw new Error("No machine configured for ECL operation.")
    }
    const eclOperators = operatorsList.filter((op) => (op.operation ?? "").toLowerCase() === "ecl")
    const operatorName = eclOperators[0]?.operatorName?.trim() || ""
    const newJobCard = await createJobCard({
      jobCardNumber: "",
      workOrderId: woId,
      operation: "ECL",
      machineId: eclMachine.id,
      operatorName,
      shift: "A",
    })
    return { id: newJobCard.id, jobCardNumber: newJobCard.jobCardNumber }
  }

  const applyFloorEclFromBarcode = async (
    barcodeRaw: string,
    options?: { closePicker?: boolean; slot?: "wip" | "rm" }
  ) => {
    const barcode = barcodeRaw.trim()
    if (!barcode) return
    setFloorEclBarcodeError(null)
    setFloorEclBarcodeChecking(true)
    try {
      const roll = await getRollByBarcode(barcode)
      if (!roll) {
        setFloorEclBarcodeError("Roll not found for this barcode.")
        return
      }
      if (roll.consumed) {
        setFloorEclBarcodeError("This roll is already consumed.")
        return
      }

      const role = getEclParentRole(roll.stage)
      if (!role) {
        setFloorEclBarcodeError(
          `Roll must be Input 1 (WIP Printing/Inspection) or Input 2 (RM Film). Current stage: ${roll.stage || "—"}`
        )
        return
      }
      if (options?.slot && options.slot !== role) {
        setFloorEclBarcodeError(
          options.slot === "wip"
            ? "This slot needs Input 1 (WIP Printing/Inspection)."
            : "This slot needs Input 2 (RM Film)."
        )
        return
      }

      let wo: WorkOrderMaster | undefined

      if (role === "wip") {
        const woInfo = await getWorkOrderByRollBarcode(barcode)
        if (!woInfo) {
          setFloorEclBarcodeError(
            "No work order linked to this roll (roll must come from a production job card)."
          )
          return
        }
        wo = eclWorkOrders.find((w) => w.id === woInfo.workOrderId)
        if (!wo) {
          try {
            const allWos = await getAllWorkOrders(0, 500)
            wo = allWos.find((w) => w.id === woInfo.workOrderId)
          } catch {
            wo = undefined
          }
        }
        if (!wo) {
          setFloorEclBarcodeError("Work order not found for this roll.")
          return
        }
        if (eclSelectedWo && wo.id !== eclSelectedWo.id) {
          setFloorEclBarcodeError("This roll belongs to a different work order.")
          return
        }
        if (isOperationSkipped(wo.skippedOperations, "ECL")) {
          setFloorEclBarcodeError("ECL was skipped for this work order.")
          return
        }
        const allowed = allowedWipStagesForDept("ECL", wo.skippedOperations)
        if (!isAllowedWipStage(roll.stage, allowed)) {
          setFloorEclBarcodeError(
            `This work order needs a ${wipStageLabel(allowed[0])} roll for ECL.`
          )
          return
        }
      } else {
        wo = eclSelectedWo ?? undefined
        if (!wo) {
          setFloorEclBarcodeError(
            "Load Input 1 (WIP film) first (or open a work order), then load Input 2 (RM Film)."
          )
          return
        }
      }

      let targetCardId: number
      try {
        const card = await ensureEclJobCard(wo.id)
        targetCardId = card.id
      } catch (err: unknown) {
        setFloorEclBarcodeError(
          (err as { message?: string })?.message || "Could not create ECL job card."
        )
        return
      }

      // Prefer card that already has the complementary parent when loading the second slot
      const cards = await getAllJobCards(0, 50, wo.id, "ECL")
      for (const card of cards) {
        try {
          const loaded = await getLoadedRolls(card.id)
          const hasWip = loaded.some((r) => getEclParentRole(r.stage) === "wip")
          const hasRm = loaded.some((r) => getEclParentRole(r.stage) === "rm")
          if (role === "wip" && !hasWip && hasRm) {
            targetCardId = card.id
            break
          }
          if (role === "rm" && hasWip && !hasRm) {
            targetCardId = card.id
            break
          }
        } catch {
          // ignore
        }
      }

      await scanRoll(targetCardId, barcode)

      setFloorEclBarcode("")
      setFloorEclDetailWipBarcode("")
      setFloorEclDetailRmBarcode("")
      setEclSelectedWo(wo)
      setEclRollsRefreshKey((key) => key + 1)
      if (options?.closePicker) {
        if (role === "rm") closeFloorEclRmPicker()
        else closeFloorEclWipPicker()
      }
    } catch (err: unknown) {
      const detail =
        (err as { response?: { data?: { detail?: string } }; message?: string })?.response?.data
          ?.detail ||
        (err as { message?: string })?.message ||
        "Could not load roll. Try again."
      setFloorEclBarcodeError(detail)
    } finally {
      setFloorEclBarcodeChecking(false)
    }
  }

  const handleFloorEclBarcodeSubmit = async () => {
    await applyFloorEclFromBarcode(floorEclBarcode)
  }

  const ensurePrintingJobCard = async (woId: number): Promise<number> => {
    const cards = await getAllJobCards(0, 50, woId, "Printing")
    for (const card of cards) {
      try {
        const current = await getCurrentRoll(card.id)
        if (!current) return card.id
      } catch {
        // ignore and try next card
      }
    }

    const [operatorsList, machinesList] = await Promise.all([
      getAllOperators(0, 500),
      getAllMachines(0, 500),
    ])
    const printingMachine = machinesList.find(
      (m) => (m.operation ?? "").toLowerCase() === "printing"
    )
    if (!printingMachine) {
      throw new Error("No machine configured for Printing operation.")
    }
    const printingOperators = operatorsList.filter(
      (op) => (op.operation ?? "").toLowerCase() === "printing"
    )
    const operatorName =
      printingOperators[0]?.operatorName?.trim() || user?.username?.trim() || "Floor"
    const newJobCard = await createJobCard({
      jobCardNumber: "",
      workOrderId: woId,
      operation: "Printing",
      machineId: printingMachine.id,
      operatorName,
      shift: "A",
    })
    return newJobCard.id
  }

  const applyFloorPrintingFromBarcode = async (
    barcodeRaw: string,
    options?: { closePicker?: boolean }
  ) => {
    const barcode = barcodeRaw.trim()
    const wo = printingSelectedWo
    if (!wo) return
    if (!barcode) {
      setFloorPrintingBarcodeError("Scan or enter a roll barcode first.")
      return
    }
    setFloorPrintingBarcodeError(null)
    setFloorPrintingBarcodeChecking(true)
    try {
      const roll = await getRollByBarcode(barcode)
      if (!roll) {
        setFloorPrintingBarcodeError("Roll not found for this barcode.")
        return
      }
      if (roll.consumed) {
        setFloorPrintingBarcodeError("This roll is already consumed.")
        return
      }
      const stage = (roll.stage ?? "").toLowerCase().replace(/-/g, "_")
      if (!isRmFilmStage(stage)) {
        setFloorPrintingBarcodeError(
          `Only RM virgin or RM Balance rolls can be loaded to Printing. Current stage: ${roll.stage || "—"}`
        )
        return
      }
      if (roll.issued) {
        setFloorPrintingBarcodeError("Roll already issued and cannot be loaded.")
        return
      }

      const targetCardId = await ensurePrintingJobCard(wo.id)
      await scanRoll(targetCardId, barcode)
      setFloorPrintingBarcode("")
      setPrintingCreateChildMessage("Roll loaded.")
      setPrintingRollsRefreshKey((key) => key + 1)
      if (options?.closePicker) closeFloorPrintingRmPicker()
    } catch (err: unknown) {
      const detail =
        (err as { response?: { data?: { detail?: string } }; message?: string })?.response?.data
          ?.detail ||
        (err as { message?: string })?.message ||
        "Could not load roll. Try again."
      setFloorPrintingBarcodeError(detail)
    } finally {
      setFloorPrintingBarcodeChecking(false)
    }
  }

  const handleFloorPrintingBarcodeSubmit = async () => {
    await applyFloorPrintingFromBarcode(floorPrintingBarcode)
  }

  const closeFloorPrintingRmPicker = () => {
    setFloorPrintingRmPickerOpen(false)
    setFloorPrintingRmRollsError(null)
    setFloorPrintingRmRolls([])
  }

  const openFloorPrintingRmPicker = async () => {
    setFloorPrintingRmPickerOpen(true)
    setFloorPrintingRmRollsLoading(true)
    setFloorPrintingRmRollsError(null)
    setFloorPrintingRmRolls([])
    try {
      const filtered = await fetchAvailableRmFilmRolls()
      setFloorPrintingRmRolls(filtered as RollsStockRow[])
      if (filtered.length === 0) {
        setFloorPrintingRmRollsError(
          "No available RM virgin or RM Balance rolls found. Try scanning a barcode instead."
        )
      }
    } catch {
      setFloorPrintingRmRollsError("Failed to load stock. Please try again.")
      setFloorPrintingRmRolls([])
    } finally {
      setFloorPrintingRmRollsLoading(false)
    }
  }

  const unloadFloorLoadedRoll = async (
    jobCardId: number,
    rollId: number,
    area: "printing" | "inspection" | "ecl" | "lamination" | "slitting"
  ) => {
    await unloadRoll(jobCardId, rollId)
    if (area === "printing") {
      setPrintingAddRollForm((prev) => (prev?.roll.id === rollId ? null : prev))
      setPrintingFormCommittedForRollId((prev) => (prev === rollId ? null : prev))
      setPrintingRollsRefreshKey((k) => k + 1)
    } else if (area === "inspection") {
      setInspectionAddRollForm((prev) => (prev?.roll.id === rollId ? null : prev))
      setInspectionFormCommittedForRollId((prev) => (prev === rollId ? null : prev))
      setInspectionRollsRefreshKey((k) => k + 1)
    } else if (area === "ecl") {
      setEclAddRollForm((prev) => (prev?.roll.id === rollId ? null : prev))
      setEclFormCommittedForRollId((prev) => (prev === rollId ? null : prev))
      setEclRollsRefreshKey((k) => k + 1)
    } else if (area === "lamination") {
      setLaminationAddRollForm((prev) => (prev?.roll.id === rollId ? null : prev))
      setLaminationFormCommittedForRollId((prev) => (prev === rollId ? null : prev))
      setLaminationRollsRefreshKey((k) => k + 1)
    } else {
      setSlittingAddRollForm((prev) => (prev?.roll.id === rollId ? null : prev))
      setSlittingRollsRefreshKey((k) => k + 1)
    }
  }

  const handleSkipWorkOrder = async (wo: WorkOrderMaster, operation: FloorSkipOperation) => {
    const label = wo.woNumber || `WO #${wo.id}`
    const nextHint =
      operation === "Slitting"
        ? "It will leave the Slitting list."
        : "It will move to the next department."
    if (!window.confirm(`Skip ${operation} for ${label}? ${nextHint}`)) return
    try {
      await skipWorkOrderOperation(wo.id, operation)
      if (operation === "Inspection") {
        if (inspectionSelectedWo?.id === wo.id) setInspectionSelectedWo(null)
        setInspectionRollsRefreshKey((k) => k + 1)
      } else if (operation === "ECL") {
        if (eclSelectedWo?.id === wo.id) setEclSelectedWo(null)
        setEclRollsRefreshKey((k) => k + 1)
      } else if (operation === "Lamination") {
        if (laminationSelectedWo?.id === wo.id) setLaminationSelectedWo(null)
        setLaminationRollsRefreshKey((k) => k + 1)
      } else {
        if (slittingSelectedWo?.id === wo.id) setSlittingSelectedWo(null)
        setSlittingRollsRefreshKey((k) => k + 1)
      }
    } catch (err: unknown) {
      const detail =
        (err as { response?: { data?: { detail?: string } }; message?: string })?.response?.data
          ?.detail ||
        (err as { message?: string })?.message ||
        "Could not skip this operation."
      window.alert(detail)
    }
  }

  const skipInspectionWorkOrder = (wo: WorkOrderMaster) => handleSkipWorkOrder(wo, "Inspection")
  const skipEclWorkOrder = (wo: WorkOrderMaster) => handleSkipWorkOrder(wo, "ECL")
  const skipLaminationWorkOrder = (wo: WorkOrderMaster) => handleSkipWorkOrder(wo, "Lamination")
  const skipSlittingWorkOrder = (wo: WorkOrderMaster) => handleSkipWorkOrder(wo, "Slitting")

  const openFloorEclWipPicker = async () => {
    const wo = eclSelectedWo
    if (!wo) {
      setFloorEclBarcodeError("Open a work order first, then select Input 1.")
      return
    }
    setFloorEclWipPickerOpen(true)
    setFloorEclWipRollsLoading(true)
    setFloorEclWipRollsError(null)
    setFloorEclWipRolls([])
    try {
      const stages = allowedWipStagesForDept("ECL", wo.skippedOperations)
      const filtered = await fetchAvailableWipRollsForWorkOrder(wo.id, stages)
      setFloorEclWipRolls(filtered as RollsStockRow[])
      if (filtered.length === 0) {
        setFloorEclWipRollsError(
          `No available ${stages.map((s) => wipStageLabel(s)).join(" or ")} rolls found for this work order. Try scanning a barcode instead.`
        )
      }
    } catch {
      setFloorEclWipRollsError("Failed to load stock. Please try again.")
      setFloorEclWipRolls([])
    } finally {
      setFloorEclWipRollsLoading(false)
    }
  }

  const openFloorEclRmPicker = async () => {
    if (!eclSelectedWo) {
      setFloorEclBarcodeError("Open a work order or load Input 1 first, then select Input 2 (RM Film).")
      return
    }
    setFloorEclRmPickerOpen(true)
    setFloorEclRmRollsLoading(true)
    setFloorEclRmRollsError(null)
    setFloorEclRmRolls([])
    try {
      const filtered = await fetchAvailableRmFilmRolls()
      setFloorEclRmRolls(filtered as RollsStockRow[])
      if (filtered.length === 0) {
        setFloorEclRmRollsError(
          "No available RM Film (virgin RM or RM Balance) rolls found. Try scanning a barcode instead."
        )
      }
    } catch {
      setFloorEclRmRollsError("Failed to load stock. Please try again.")
      setFloorEclRmRolls([])
    } finally {
      setFloorEclRmRollsLoading(false)
    }
  }

  const closeFloorLaminationWipPicker = () => {
    setFloorLaminationWipPickerOpen(false)
    setFloorLaminationWipRollsError(null)
    setFloorLaminationWipRolls([])
  }

  const closeFloorLaminationRmPicker = () => {
    setFloorLaminationRmPickerOpen(false)
    setFloorLaminationRmRollsError(null)
    setFloorLaminationRmRolls([])
  }

  const ensureLaminationJobCard = async (woId: number): Promise<{ id: number; jobCardNumber: string }> => {
    const cards = await getAllJobCards(0, 50, woId, "Lamination")
    const cardInfos = await Promise.all(
      cards.map(async (card) => {
        try {
          const rolls = await getLoadedRolls(card.id)
          return { card, rolls }
        } catch {
          return { card, rolls: [] as CurrentRoll[] }
        }
      })
    )

    const hasRole = (rolls: CurrentRoll[], role: "wip" | "rm") =>
      rolls.some((r) => getLaminationParentRole(r.stage) === role)

    const incompletePair = cardInfos.find(
      ({ rolls }) =>
        (hasRole(rolls, "wip") && !hasRole(rolls, "rm")) ||
        (!hasRole(rolls, "wip") && hasRole(rolls, "rm"))
    )
    if (incompletePair) return { id: incompletePair.card.id, jobCardNumber: incompletePair.card.jobCardNumber }

    const empty = cardInfos.find(({ rolls }) => rolls.length === 0)
    if (empty) return { id: empty.card.id, jobCardNumber: empty.card.jobCardNumber }

    if (cards.length > 0) {
      const full = cardInfos.every(
        ({ rolls }) => hasRole(rolls, "wip") && hasRole(rolls, "rm")
      )
      if (!full) {
        return { id: cards[0].id, jobCardNumber: cards[0].jobCardNumber }
      }
    }

    const [operatorsList, machinesList] = await Promise.all([
      getAllOperators(0, 500),
      getAllMachines(0, 500),
    ])
    const laminationMachine = machinesList.find(
      (m) => (m.operation ?? "").toLowerCase() === "lamination"
    )
    if (!laminationMachine) {
      throw new Error("No machine configured for Lamination operation.")
    }
    const laminationOperators = operatorsList.filter(
      (op) => (op.operation ?? "").toLowerCase() === "lamination"
    )
    const operatorName =
      laminationOperators[0]?.operatorName?.trim() || user?.username?.trim() || "Floor"
    const newJobCard = await createJobCard({
      jobCardNumber: "",
      workOrderId: woId,
      operation: "Lamination",
      machineId: laminationMachine.id,
      operatorName,
      shift: "A",
    })
    return { id: newJobCard.id, jobCardNumber: newJobCard.jobCardNumber }
  }

  const applyFloorLaminationFromBarcode = async (
    barcodeRaw: string,
    options?: { closePicker?: boolean; slot?: "wip" | "rm" }
  ) => {
    const barcode = barcodeRaw.trim()
    if (!barcode) return
    setFloorLaminationBarcodeError(null)
    setFloorLaminationBarcodeChecking(true)
    try {
      const roll = await getRollByBarcode(barcode)
      if (!roll) {
        setFloorLaminationBarcodeError("Roll not found for this barcode.")
        return
      }
      if (roll.consumed) {
        setFloorLaminationBarcodeError("This roll is already consumed.")
        return
      }

      const role = getLaminationParentRole(roll.stage)
      if (!role) {
        setFloorLaminationBarcodeError(
          `Roll must be a WIP parent or RM Film (virgin RM / RM Balance). Current stage: ${roll.stage || "—"}`
        )
        return
      }
      if (options?.slot && options.slot !== role) {
        setFloorLaminationBarcodeError(
          options.slot === "wip"
            ? "This slot needs a WIP parent roll."
            : "This slot needs an RM Film (virgin RM or RM Balance) roll."
        )
        return
      }

      let wo: WorkOrderMaster | undefined

      if (role === "wip") {
        const woInfo = await getWorkOrderByRollBarcode(barcode)
        if (!woInfo) {
          setFloorLaminationBarcodeError(
            "No work order linked to this roll (roll must come from a production job card)."
          )
          return
        }
        wo = laminationWorkOrders.find((w) => w.id === woInfo.workOrderId)
        if (!wo) {
          try {
            const allWos = await getAllWorkOrders(0, 500)
            wo = allWos.find((w) => w.id === woInfo.workOrderId)
          } catch {
            wo = undefined
          }
        }
        if (!wo) {
          setFloorLaminationBarcodeError("Work order not found for this roll.")
          return
        }
        if (isOperationSkipped(wo.skippedOperations, "Lamination")) {
          setFloorLaminationBarcodeError("Lamination was skipped for this work order.")
          return
        }
        const allowed = allowedWipStagesForDept("Lamination", wo.skippedOperations)
        if (!isAllowedWipStage(roll.stage, allowed)) {
          setFloorLaminationBarcodeError(
            `This work order needs a ${wipStageLabel(allowed[0])} roll for Lamination.`
          )
          return
        }
      } else {
        wo = laminationSelectedWo ?? undefined
        if (!wo) {
          setFloorLaminationBarcodeError(
            "Load the WIP parent first (or open a work order), then load RM Film."
          )
          return
        }
      }

      let targetCardId: number
      try {
        const card = await ensureLaminationJobCard(wo.id)
        targetCardId = card.id
      } catch (err: unknown) {
        setFloorLaminationBarcodeError(
          (err as { message?: string })?.message || "Could not create Lamination job card."
        )
        return
      }

      const cards = await getAllJobCards(0, 50, wo.id, "Lamination")
      for (const card of cards) {
        try {
          const loaded = await getLoadedRolls(card.id)
          const hasWip = loaded.some((r) => getLaminationParentRole(r.stage) === "wip")
          const hasRm = loaded.some((r) => getLaminationParentRole(r.stage) === "rm")
          if (role === "wip" && !hasWip && hasRm) {
            targetCardId = card.id
            break
          }
          if (role === "rm" && hasWip && !hasRm) {
            targetCardId = card.id
            break
          }
        } catch {
          // ignore
        }
      }

      await scanRoll(targetCardId, barcode)

      setFloorLaminationBarcode("")
      setFloorLaminationDetailWipBarcode("")
      setFloorLaminationDetailRmBarcode("")
      setLaminationSelectedWo(wo)
      setLaminationRollsRefreshKey((key) => key + 1)
      if (options?.closePicker) {
        if (role === "rm") closeFloorLaminationRmPicker()
        else closeFloorLaminationWipPicker()
      }
    } catch (err: unknown) {
      const detail =
        (err as { response?: { data?: { detail?: string } }; message?: string })?.response?.data
          ?.detail ||
        (err as { message?: string })?.message ||
        "Could not load roll. Try again."
      setFloorLaminationBarcodeError(detail)
    } finally {
      setFloorLaminationBarcodeChecking(false)
    }
  }

  const handleFloorLaminationBarcodeSubmit = async () => {
    await applyFloorLaminationFromBarcode(floorLaminationBarcode)
  }

  const openFloorLaminationWipPicker = async () => {
    const wo = laminationSelectedWo
    if (!wo) {
      setFloorLaminationBarcodeError("Open a work order first, then select Input 1.")
      return
    }
    setFloorLaminationWipPickerOpen(true)
    setFloorLaminationWipRollsLoading(true)
    setFloorLaminationWipRollsError(null)
    setFloorLaminationWipRolls([])
    try {
      const stages = allowedWipStagesForDept("Lamination", wo.skippedOperations)
      const filtered = await fetchAvailableWipRollsForWorkOrder(wo.id, stages)
      setFloorLaminationWipRolls(filtered as RollsStockRow[])
      if (filtered.length === 0) {
        setFloorLaminationWipRollsError(
          `No available ${stages.map((s) => wipStageLabel(s)).join(" or ")} rolls found for this work order. Try scanning a barcode instead.`
        )
      }
    } catch {
      setFloorLaminationWipRollsError("Failed to load stock. Please try again.")
      setFloorLaminationWipRolls([])
    } finally {
      setFloorLaminationWipRollsLoading(false)
    }
  }

  const openFloorLaminationRmPicker = async () => {
    if (!laminationSelectedWo) {
      setFloorLaminationBarcodeError(
        "Open a work order or load the WIP parent first, then select RM Film."
      )
      return
    }
    setFloorLaminationRmPickerOpen(true)
    setFloorLaminationRmRollsLoading(true)
    setFloorLaminationRmRollsError(null)
    setFloorLaminationRmRolls([])
    try {
      const filtered = await fetchAvailableRmFilmRolls()
      setFloorLaminationRmRolls(filtered as RollsStockRow[])
      if (filtered.length === 0) {
        setFloorLaminationRmRollsError(
          "No available RM Film (virgin RM or RM Balance) rolls found. Try scanning a barcode instead."
        )
      }
    } catch {
      setFloorLaminationRmRollsError("Failed to load stock. Please try again.")
      setFloorLaminationRmRolls([])
    } finally {
      setFloorLaminationRmRollsLoading(false)
    }
  }

  const openFloorInspectionWipPicker = async () => {
    const wo = inspectionSelectedWo
    if (!wo) return
    setFloorInspectionWipPickerOpen(true)
    setFloorInspectionWipRollsLoading(true)
    setFloorInspectionWipRollsError(null)
    setFloorInspectionWipRolls([])
    try {
      const rolls = await getRollsStockByWorkOrder(wo.id, "wip_printed")
      const byId = new Map<number, RollsStockRow>()
      for (const roll of rolls as RollsStockRow[]) byId.set(roll.id, roll)
      let frontier = rolls.map((r) => r.id)
      while (frontier.length > 0) {
        const children = (await getRollsStockByParentIds(frontier, "wip_printed")) as RollsStockRow[]
        const next: number[] = []
        for (const child of children) {
          if (!byId.has(child.id)) {
            byId.set(child.id, child)
            next.push(child.id)
          }
        }
        frontier = next
      }
      const filtered = [...byId.values()].filter((r) => !r.consumed && !r.issued)
      setFloorInspectionWipRolls(filtered as RollsStockRow[])
      if (filtered.length === 0) {
        setFloorInspectionWipRollsError(
          "No available WIP printing rolls found for this work order. Try scanning a barcode instead."
        )
      }
    } catch {
      setFloorInspectionWipRollsError("Failed to load stock. Please try again.")
      setFloorInspectionWipRolls([])
    } finally {
      setFloorInspectionWipRollsLoading(false)
    }
  }

  const closeFloorSlittingParentPicker = () => {
    setFloorSlittingParentPickerOpen(false)
    setFloorSlittingParentRollsError(null)
    setFloorSlittingParentRolls([])
  }

  const ensureSlittingJobCard = async (woId: number): Promise<{ id: number; jobCardNumber: string }> => {
    const cards = await getAllJobCards(0, 50, woId, "Slitting")
    for (const card of cards) {
      try {
        const rolls = await getLoadedRolls(card.id)
        if (rolls.length === 0) {
          return { id: card.id, jobCardNumber: card.jobCardNumber }
        }
      } catch {
        // try next
      }
    }

    const [operatorsList, machinesList] = await Promise.all([
      getAllOperators(0, 500),
      getAllMachines(0, 500),
    ])
    const slittingMachine = machinesList.find(
      (m) => (m.operation ?? "").toLowerCase() === "slitting"
    )
    if (!slittingMachine) {
      throw new Error("No machine configured for Slitting operation.")
    }
    const slittingOperators = operatorsList.filter(
      (op) => (op.operation ?? "").toLowerCase() === "slitting"
    )
    const operatorName =
      slittingOperators[0]?.operatorName?.trim() || user?.username?.trim() || "Floor"
    const newJobCard = await createJobCard({
      jobCardNumber: "",
      workOrderId: woId,
      operation: "Slitting",
      machineId: slittingMachine.id,
      operatorName,
      shift: "A",
    })
    return { id: newJobCard.id, jobCardNumber: newJobCard.jobCardNumber }
  }

  const applyFloorSlittingFromBarcode = async (
    barcodeRaw: string,
    options?: { closePicker?: boolean }
  ) => {
    const barcode = barcodeRaw.trim()
    if (!barcode) return
    setFloorSlittingBarcodeError(null)
    setFloorSlittingBarcodeChecking(true)
    try {
      const roll = await getRollByBarcode(barcode)
      if (!roll) {
        setFloorSlittingBarcodeError("Roll not found for this barcode.")
        return
      }
      if (roll.consumed) {
        setFloorSlittingBarcodeError("This roll is already consumed.")
        return
      }
      if (!isSlittingParentStage(roll.stage)) {
        setFloorSlittingBarcodeError(
          `Roll must be a previous-stage WIP roll. Current stage: ${roll.stage || "—"}`
        )
        return
      }

      const woInfo = await getWorkOrderByRollBarcode(barcode)
      if (!woInfo) {
        setFloorSlittingBarcodeError(
          "No work order linked to this roll (roll must come from a production job card)."
        )
        return
      }

      let wo = slittingWorkOrders.find((w) => w.id === woInfo.workOrderId)
      if (!wo) {
        try {
          const allWos = await getAllWorkOrders(0, 500)
          wo = allWos.find((w) => w.id === woInfo.workOrderId)
        } catch {
          wo = undefined
        }
      }
      if (!wo) {
        setFloorSlittingBarcodeError("Work order not found for this roll.")
        return
      }
      if (slittingSelectedWo && wo.id !== slittingSelectedWo.id) {
        setFloorSlittingBarcodeError("This roll belongs to another work order.")
        return
      }
      if (isOperationSkipped(wo.skippedOperations, "Slitting")) {
        setFloorSlittingBarcodeError("Slitting was skipped for this work order.")
        return
      }
      const readyStage = slittingParentStage(wo.skippedOperations, wo.itemRouting)
      if (!readyStage) {
        setFloorSlittingBarcodeError("Slitting is not in this item's routing.")
        return
      }
      if (!isAllowedWipStage(roll.stage, [readyStage])) {
        setFloorSlittingBarcodeError(
          `This roll is not ready for slitting. The steps after printing must be skipped or complete, so the roll must be a ${wipStageLabel(readyStage)} roll.`
        )
        return
      }

      const card = await ensureSlittingJobCard(wo.id)
      await scanRoll(card.id, barcode)

      setFloorSlittingBarcode("")
      setSlittingSelectedWo(wo)
      setSlittingRollsRefreshKey((key) => key + 1)
      if (options?.closePicker) closeFloorSlittingParentPicker()
    } catch (err: unknown) {
      const detail =
        (err as { response?: { data?: { detail?: string } }; message?: string })?.response?.data
          ?.detail ||
        (err as { message?: string })?.message ||
        "Could not load roll. Try again."
      setFloorSlittingBarcodeError(detail)
    } finally {
      setFloorSlittingBarcodeChecking(false)
    }
  }

  const handleFloorSlittingBarcodeSubmit = async () => {
    await applyFloorSlittingFromBarcode(floorSlittingBarcode)
  }

  const openFloorSlittingParentPicker = async () => {
    setFloorSlittingParentPickerOpen(true)
    setFloorSlittingParentRollsLoading(true)
    setFloorSlittingParentRollsError(null)
    setFloorSlittingParentRolls([])
    try {
      const workOrders = slittingSelectedWo
        ? [slittingSelectedWo]
        : await workOrdersWithSlittingNext()
      const filtered = await fetchRollsReadyForSlitting(workOrders)
      setFloorSlittingParentRolls(filtered)
      if (filtered.length === 0) {
        setFloorSlittingParentRollsError(
          slittingSelectedWo
            ? "No roll on this work order is ready for slitting. Slitting must be required, and every later step in the routing must be skipped or complete."
            : "No rolls are ready for slitting. Slitting must be in the routing, and every step after printing must be skipped or complete."
        )
      }
    } catch {
      setFloorSlittingParentRollsError("Failed to load stock. Please try again.")
      setFloorSlittingParentRolls([])
    } finally {
      setFloorSlittingParentRollsLoading(false)
    }
  }

  // Reload the printing list when the operator comes back from a work order.
  useEffect(() => {
    if (printingSelectedWo) {
      printingDetailWasOpenRef.current = true
      return
    }
    if (!printingDetailWasOpenRef.current) return
    printingDetailWasOpenRef.current = false
    if (isFloorUser && floorView === "printing") {
      setPrintingListRefreshKey((key) => key + 1)
    }
  }, [printingSelectedWo, isFloorUser, floorView])

  selectedWorkOrderIdRef.current = {
    printing: printingSelectedWo?.id ?? null,
    inspection: inspectionSelectedWo?.id ?? null,
    ecl: eclSelectedWo?.id ?? null,
    lamination: laminationSelectedWo?.id ?? null,
    slitting: slittingSelectedWo?.id ?? null,
  }

  const restorePendingWorkOrder = (
    department: FloorDepartmentId,
    workOrders: WorkOrderMaster[],
    setSelected: Dispatch<SetStateAction<WorkOrderMaster | null>>,
    clearForm: () => void
  ) => {
    const pendingId = pendingWorkOrderIds.current[department]
    if (pendingId == null) return
    delete pendingWorkOrderIds.current[department]
    if (selectedWorkOrderIdRef.current[department] != null) return
    const match = workOrders.find((wo) => wo.id === pendingId)
    if (match) setSelected(match)
    else clearForm()
  }

  // Floor Printing page: work orders with a Printing job card, including ones
  // already marked printed, until every required stage on the track is done.
  useEffect(() => {
    if (!isFloorUser || floorView !== "printing") return
    let cancelled = false
    const run = async () => {
      const silent = printingListLoadedRef.current
      if (!silent) setPrintingLoading(true)
      setPrintingError(null)
      try {
        const cards = await getAllJobCards(0, 500, undefined, "Printing")
        const printingWorkOrderIds = new Set<number>(cards.map((c) => c.workOrderId))
        if (cancelled) return
        const allWos = await getAllWorkOrders(0, 500)
        const filtered = allWos.filter(
          (wo) =>
            printingWorkOrderIds.has(wo.id) &&
            wo.status !== "completed" &&
            wo.status !== "cancelled"
        )
        const tracks = await getWorkOrderTracks(filtered.map((wo) => wo.id))
        if (cancelled) return
        const visiblePrinting = filtered.filter((wo) => !isTrackFullyComplete(tracks[wo.id]))
        setPrintingTracks(tracks)
        setPrintingWorkOrders(visiblePrinting)
        printingListLoadedRef.current = true
        restorePendingWorkOrder("printing", visiblePrinting, setPrintingSelectedWo, () =>
          setPrintingAddRollForm(null)
        )
      } catch (err) {
        if (!cancelled && !silent) {
          setPrintingError("Failed to load work orders.")
          setPrintingWorkOrders([])
          setPrintingTracks({})
        }
      } finally {
        if (!cancelled) setPrintingLoading(false)
      }
    }
    run()
    return () => {
      cancelled = true
    }
  }, [isFloorUser, floorView, printingListRefreshKey])

  // Floor Inspection page: WOs with available WIP Printing rolls to load,
  // plus WOs that already have an Inspection job card with a loaded roll.
  useEffect(() => {
    if (!isFloorUser || floorView !== "inspection") return
    let cancelled = false
    const run = async () => {
      setInspectionLoading(true)
      setInspectionError(null)
      try {
        const visibleInspection = await loadVisibleDepartmentWorkOrders("Inspection")
        if (cancelled) return
        setInspectionWorkOrders(visibleInspection)
        restorePendingWorkOrder("inspection", visibleInspection, setInspectionSelectedWo, () =>
          setInspectionAddRollForm(null)
        )
      } catch (err) {
        if (!cancelled) {
          setInspectionError("Failed to load work orders.")
          setInspectionWorkOrders([])
        }
      } finally {
        if (!cancelled) setInspectionLoading(false)
      }
    }
    run()
    return () => {
      cancelled = true
    }
  }, [isFloorUser, floorView, inspectionRollsRefreshKey])

  // Floor ECL: WOs with available WIP Inspection rolls (or WIP Printing if Inspection skipped),
  // plus WOs that already have an ECL job card with a loaded roll.
  useEffect(() => {
    if (!isFloorUser || floorView !== "ecl") return
    let cancelled = false
    const run = async () => {
      setEclLoading(true)
      setEclError(null)
      try {
        const visibleEcl = await loadVisibleDepartmentWorkOrders("ECL")
        if (cancelled) return
        setEclWorkOrders(visibleEcl)
        restorePendingWorkOrder("ecl", visibleEcl, setEclSelectedWo, () => setEclAddRollForm(null))
      } catch (err) {
        if (!cancelled) {
          setEclError("Failed to load work orders.")
          setEclWorkOrders([])
        }
      } finally {
        if (!cancelled) setEclLoading(false)
      }
    }
    run()
    return () => {
      cancelled = true
    }
  }, [isFloorUser, floorView, eclRollsRefreshKey])

  // Floor Lamination: WOs with available WIP ECL rolls (or previous WIP if ECL skipped),
  // plus WOs that already have a Lamination job card with a loaded roll.
  useEffect(() => {
    if (!isFloorUser || floorView !== "lamination") return
    let cancelled = false
    const run = async () => {
      setLaminationLoading(true)
      setLaminationError(null)
      try {
        const visibleLamination = await loadVisibleDepartmentWorkOrders("Lamination")
        if (cancelled) return
        setLaminationWorkOrders(visibleLamination)
        restorePendingWorkOrder("lamination", visibleLamination, setLaminationSelectedWo, () =>
          setLaminationAddRollForm(null)
        )
      } catch (err) {
        if (!cancelled) {
          setLaminationError("Failed to load work orders.")
          setLaminationWorkOrders([])
        }
      } finally {
        if (!cancelled) setLaminationLoading(false)
      }
    }
    run()
    return () => {
      cancelled = true
    }
  }, [isFloorUser, floorView, laminationRollsRefreshKey])

  // Floor Slitting: WOs with available WIP Lamination rolls (or previous WIP if Lamination skipped),
  // plus WOs that already have a Slitting job card with a loaded parent.
  useEffect(() => {
    if (!isFloorUser || floorView !== "slitting") return
    let cancelled = false
    const run = async () => {
      setSlittingLoading(true)
      setSlittingError(null)
      try {
        const visibleSlitting = await loadSlittingWorkOrders()
        if (cancelled) return
        setSlittingWorkOrders(visibleSlitting)
        restorePendingWorkOrder("slitting", visibleSlitting, setSlittingSelectedWo, () =>
          setSlittingAddRollForm(null)
        )
      } catch (err) {
        if (!cancelled) {
          setSlittingError("Failed to load work orders.")
          setSlittingWorkOrders([])
        }
      } finally {
        if (!cancelled) setSlittingLoading(false)
      }
    }
    run()
    return () => {
      cancelled = true
    }
  }, [isFloorUser, floorView, slittingRollsRefreshKey])

  // When Floor user selects a work order in Printing section, fetch current loaded roll(s) and show form for first roll
  useEffect(() => {
    if (!printingSelectedWo) {
      if (pendingWorkOrderIds.current.printing != null) return
      setPrintingLoadedRolls([])
      setPrintingAddRollForm(null)
      setPrintingAddRollEditingField(null)
      return
    }
    let cancelled = false
    const run = async () => {
      setPrintingRollsLoading(true)
      try {
        const cards = await getAllJobCards(0, 20, printingSelectedWo.id, "Printing")
        const results = await Promise.all(
          cards.map(async (c) => {
            try {
              const rolls = await getLoadedRolls(c.id)
              return rolls.map((roll) => ({
                jobCardNumber: c.jobCardNumber,
                jobCardId: c.id,
                operatorName: c.operatorName,
                shift: c.shift,
                roll,
              }))
            } catch {
              return [] as { jobCardNumber: string; jobCardId: number; operatorName?: string; shift?: string; roll: CurrentRoll }[]
            }
          })
        )
        if (!cancelled) {
          const loaded = results.flat()
          setPrintingLoadedRolls(loaded)
          if (loaded.length > 0) {
            const first = loaded[0]
            const grossFromScale = scaleWeight != null ? String(scaleWeight) : ""
            setPrintingAddRollForm((prev) => {
              if (prev?.roll.id === first.roll.id) {
                return {
                  ...withFreshLoadedRoll(prev, first),
                  operatorName: first.operatorName ?? prev.operatorName,
                  shift: first.shift ?? prev.shift,
                }
              }
              return {
                jobCardNumber: first.jobCardNumber,
                jobCardId: first.jobCardId,
                roll: first.roll,
                parent: {
                  gradeId: undefined,
                  density: first.roll.itemDensity ?? first.roll.item_density ?? undefined,
                },
                size: first.roll.size != null ? String(first.roll.size) : "",
                micron: first.roll.micron != null ? String(first.roll.micron) : "",
                netweight: "",
                meter: "",
                grossweight: grossFromScale,
                wastage: "0",
                plainWastage: "0",
                printedWastage: "0",
                inkGsm: "",
                noOfTag: "",
                noOfCuts: "",
                remark: "",
                operatorName: first.operatorName ?? "",
                shift: first.shift ?? "",
                balanceweight:
                  first.roll.balanceWeight != null
                    ? String(first.roll.balanceWeight)
                    : first.roll.balance_weight != null
                      ? String(first.roll.balance_weight)
                      : "",
                semiConsumed: false,
              }
            })
            try {
              const parent = await getRollsStockById(first.roll.id)
              if (!cancelled) {
                setPrintingAddRollEditingField(null)
                setPrintingAddRollForm((prev) => {
                  if (!prev || prev.roll.id !== first.roll.id) return prev
                  return {
                    ...prev,
                    parent: {
                      gradeId: parent.gradeId ?? prev.parent.gradeId,
                      density: parent.itemDensity ?? prev.parent.density,
                    },
                    balanceweight:
                      parent.balanceWeight != null ? String(parent.balanceWeight) : prev.balanceweight,
                  }
                })
              }
            } catch {
              // Keep the in-progress form; grade can stay unset.
            }
          } else {
            setPrintingAddRollForm(null)
            setPrintingAddRollEditingField(null)
          }
        }
      } catch {
        if (!cancelled) {
          setPrintingLoadedRolls([])
          setPrintingAddRollForm(null)
          setPrintingAddRollEditingField(null)
        }
      } finally {
        if (!cancelled) setPrintingRollsLoading(false)
      }
    }
    run()
    return () => {
      cancelled = true
    }
  }, [printingSelectedWo?.id, printingRollsRefreshKey])

  // When Floor user selects a work order in Inspection section, fetch current loaded roll(s) and show form for first roll
  useEffect(() => {
    if (!inspectionSelectedWo) {
      if (pendingWorkOrderIds.current.inspection != null) return
      setInspectionLoadedRolls([])
      setInspectionAddRollForm(null)
      setInspectionAddRollEditingField(null)
      return
    }
    let cancelled = false
    const run = async () => {
      setInspectionRollsLoading(true)
      try {
        const cards = await getAllJobCards(0, 20, inspectionSelectedWo.id, "Inspection")
        const results = await Promise.all(
          cards.map(async (c) => {
            try {
              const roll = await getCurrentRoll(c.id)
              return { jobCardNumber: c.jobCardNumber, jobCardId: c.id, roll }
            } catch {
              return { jobCardNumber: c.jobCardNumber, jobCardId: c.id, roll: null }
            }
          })
        )
        if (!cancelled) {
          const loaded = results
            .filter((r): r is { jobCardNumber: string; jobCardId: number; roll: CurrentRoll } => r.roll != null)
            .map((row) => {
              const card = cards.find((c) => c.id === row.jobCardId)
              return {
                ...row,
                operatorName: card?.operatorName,
                shift: card?.shift,
              }
            })
          setInspectionLoadedRolls(loaded)
          if (loaded.length > 0) {
            const first = loaded[0]
            const firstCard = cards.find((c) => c.id === first.jobCardId)
            const wastage = "0"
            setInspectionAddRollForm((prev) => {
              if (prev?.roll.id === first.roll.id) return withFreshLoadedRoll(prev, first)
              return {
                jobCardNumber: first.jobCardNumber,
                jobCardId: first.jobCardId,
                roll: first.roll,
                parent: {
                  gradeId: undefined,
                  operatorName: first.roll.operatorName ?? first.roll.operator_name ?? undefined,
                  noOfCuts: first.roll.noOfCuts ?? first.roll.no_of_cuts ?? null,
                  noOfTag: first.roll.noOfTag ?? first.roll.no_of_tag ?? null,
                  netweight: first.roll.netweight != null ? Number(first.roll.netweight) : null,
                },
                size: first.roll.size != null ? String(first.roll.size) : "",
                micron: first.roll.micron != null ? String(first.roll.micron) : "",
                netweight: "",
                wastage,
                wastageReason: "",
                noOfTag: "",
                noOfCuts: "",
                operatorName: "",
                shift: firstCard?.shift ?? "A",
                remark: "",
                balanceweight:
                  first.roll.balanceWeight != null
                    ? String(first.roll.balanceWeight)
                    : first.roll.balance_weight != null
                      ? String(first.roll.balance_weight)
                      : "",
                semiConsumed: false,
              }
            })
            try {
              const parent = await getRollsStockById(first.roll.id)
              if (!cancelled) {
                setInspectionAddRollEditingField(null)
                setInspectionAddRollForm((prev) => {
                  if (!prev || prev.roll.id !== first.roll.id) return prev
                  return {
                    ...prev,
                    parent: {
                      gradeId: parent.gradeId ?? prev.parent.gradeId,
                      operatorName: parent.operatorName ?? prev.parent.operatorName,
                      noOfCuts: parent.noOfCuts ?? prev.parent.noOfCuts ?? null,
                      noOfTag: parent.noOfTag ?? prev.parent.noOfTag ?? null,
                      netweight:
                        parent.netweight != null ? Number(parent.netweight) : prev.parent.netweight,
                    },
                    balanceweight:
                      parent.balanceWeight != null ? String(parent.balanceWeight) : prev.balanceweight,
                  }
                })
              }
            } catch {
              // Keep the in-progress form; grade can stay unset.
            }
          } else {
            setInspectionAddRollForm(null)
            setInspectionAddRollEditingField(null)
          }
        }
      } catch {
        if (!cancelled) {
          setInspectionLoadedRolls([])
          setInspectionAddRollForm(null)
          setInspectionAddRollEditingField(null)
        }
      } finally {
        if (!cancelled) setInspectionRollsLoading(false)
      }
    }
    run()
    return () => {
      cancelled = true
    }
  }, [inspectionSelectedWo?.id, inspectionRollsRefreshKey])

  // When Floor user selects a work order in ECL section, fetch loaded roll(s) and show form
  useEffect(() => {
    if (!eclSelectedWo) {
      if (pendingWorkOrderIds.current.ecl != null) return
      setEclLoadedRolls([])
      setEclAddRollForm(null)
      setEclAddRollEditingField(null)
      return
    }
    let cancelled = false
    const run = async () => {
      setEclRollsLoading(true)
      try {
        const cards = await getAllJobCards(0, 20, eclSelectedWo.id, "ECL")
        const cardRollSets = await Promise.all(
          cards.map(async (c) => {
            try {
              const rolls = await getLoadedRolls(c.id)
              return { jobCardNumber: c.jobCardNumber, jobCardId: c.id, rolls }
            } catch {
              return { jobCardNumber: c.jobCardNumber, jobCardId: c.id, rolls: [] as CurrentRoll[] }
            }
          })
        )
        if (cancelled) return

        // Prefer the job card that already has both parents, else the one with the most loaded parents
        const scored = cardRollSets
          .map((set) => {
            const hasWip = set.rolls.some((r) => getEclParentRole(r.stage) === "wip")
            const hasRm = set.rolls.some((r) => getEclParentRole(r.stage) === "rm")
            const score = (hasWip && hasRm ? 100 : 0) + set.rolls.length
            return { ...set, score }
          })
          .sort((a, b) => b.score - a.score)

        const best = scored[0]
        const loaded =
          best && best.rolls.length > 0
            ? best.rolls.map((roll) => ({
                jobCardNumber: best.jobCardNumber,
                jobCardId: best.jobCardId,
                roll,
              }))
            : []

        setEclLoadedRolls(loaded)

        const wipEntry = loaded.find((r) => getEclParentRole(r.roll.stage) === "wip")
        const formSource = wipEntry ?? loaded[0]
        if (formSource) {
          try {
            const parent = await getRollsStockById(formSource.roll.id)
            if (!cancelled) {
              setEclAddRollEditingField(null)
              setEclAddRollForm((prev) => {
                if (prev?.jobCardId === formSource.jobCardId && prev.roll.id === formSource.roll.id) {
                  return {
                    ...withFreshLoadedRoll(prev, formSource),
                    parent: { gradeId: parent.gradeId ?? prev.parent.gradeId },
                  }
                }
                return {
                  jobCardNumber: formSource.jobCardNumber,
                  jobCardId: formSource.jobCardId,
                  roll: formSource.roll,
                  parent: { gradeId: parent.gradeId },
                  size: formSource.roll.size != null ? String(formSource.roll.size) : "",
                  micron: formSource.roll.micron != null ? String(formSource.roll.micron) : "",
                  netweight: "",
                  extrusionKg: "",
                  trimWastage: "0",
                  lumpsWastage: "0",
                  eclOutputWastage: "0",
                  wipWastage: "0",
                  rmWastage: "0",
                  wipBalance: "",
                  rmBalance: "",
                  wipSemiConsumed: false,
                  rmSemiConsumed: false,
                  operatorName: "",
                  shift: "A",
                  remark: "",
                }
              })
            }
          } catch {
            if (!cancelled) {
              setEclAddRollForm(null)
              setEclAddRollEditingField(null)
            }
          }
        } else {
          setEclAddRollForm(null)
          setEclAddRollEditingField(null)
        }
      } catch {
        if (!cancelled) {
          setEclLoadedRolls([])
          setEclAddRollForm(null)
          setEclAddRollEditingField(null)
        }
      } finally {
        if (!cancelled) setEclRollsLoading(false)
      }
    }
    run()
    return () => { cancelled = true }
  }, [eclSelectedWo?.id, eclRollsRefreshKey])

  // When Floor user selects a work order in Lamination section, fetch loaded roll(s) and show form
  useEffect(() => {
    if (!laminationSelectedWo) {
      if (pendingWorkOrderIds.current.lamination != null) return
      setLaminationLoadedRolls([])
      setLaminationAddRollForm(null)
      return
    }
    let cancelled = false
    const run = async () => {
      setLaminationRollsLoading(true)
      try {
        const cards = await getAllJobCards(0, 20, laminationSelectedWo.id, "Lamination")
        const cardRollSets = await Promise.all(
          cards.map(async (c) => {
            try {
              const rolls = await getLoadedRolls(c.id)
              return { jobCardNumber: c.jobCardNumber, jobCardId: c.id, rolls }
            } catch {
              return { jobCardNumber: c.jobCardNumber, jobCardId: c.id, rolls: [] as CurrentRoll[] }
            }
          })
        )
        if (cancelled) return

        const scored = cardRollSets
          .map((set) => {
            const hasWip = set.rolls.some((r) => getLaminationParentRole(r.stage) === "wip")
            const hasRm = set.rolls.some((r) => getLaminationParentRole(r.stage) === "rm")
            const score = (hasWip && hasRm ? 100 : 0) + set.rolls.length
            return { ...set, score }
          })
          .sort((a, b) => b.score - a.score)

        const best = scored[0]
        const loaded =
          best && best.rolls.length > 0
            ? best.rolls.map((roll) => ({
                jobCardNumber: best.jobCardNumber,
                jobCardId: best.jobCardId,
                roll,
              }))
            : []

        setLaminationLoadedRolls(loaded)

        const wipEntry = loaded.find((r) => getLaminationParentRole(r.roll.stage) === "wip")
        const formSource = wipEntry ?? loaded[0]
        if (formSource) {
          try {
            const parent = await getRollsStockById(formSource.roll.id)
            if (!cancelled) {
              setLaminationAddRollForm((prev) => {
                if (prev?.jobCardId === formSource.jobCardId && prev.roll.id === formSource.roll.id) {
                  return {
                    ...withFreshLoadedRoll(prev, formSource),
                    parent: { gradeId: parent.gradeId ?? prev.parent.gradeId },
                  }
                }
                return {
                  jobCardNumber: formSource.jobCardNumber,
                  jobCardId: formSource.jobCardId,
                  roll: formSource.roll,
                  parent: { gradeId: parent.gradeId },
                  size: formSource.roll.size != null ? String(formSource.roll.size) : "",
                  micron: formSource.roll.micron != null ? String(formSource.roll.micron) : "",
                  netweight: "",
                  wipWastage: "0",
                  rmWastage: "0",
                  wipBalance: "",
                  rmBalance: "",
                  wipSemiConsumed: false,
                  rmSemiConsumed: false,
                  operatorName: "",
                  shift: "A",
                  remark: "",
                  meter: "",
                  adhesiveOh: "",
                  adhesiveNco: "",
                  ohPercent: "",
                  gsm: "",
                  coatingGsm: "",
                  ply: "2 Ply",
                }
              })
            }
          } catch {
            if (!cancelled) {
              setLaminationAddRollForm(null)
            }
          }
        } else {
          setLaminationAddRollForm(null)
        }
      } catch {
        if (!cancelled) {
          setLaminationLoadedRolls([])
          setLaminationAddRollForm(null)
        }
      } finally {
        if (!cancelled) setLaminationRollsLoading(false)
      }
    }
    run()
    return () => { cancelled = true }
  }, [laminationSelectedWo?.id, laminationRollsRefreshKey])

  // When Floor user selects a work order in Slitting section, fetch loaded parent and show output form
  useEffect(() => {
    if (!slittingSelectedWo) {
      if (pendingWorkOrderIds.current.slitting != null) return
      setSlittingLoadedRolls([])
      setSlittingAddRollForm(null)
      return
    }
    let cancelled = false
    const run = async () => {
      setSlittingRollsLoading(true)
      try {
        const cards = await getAllJobCards(0, 20, slittingSelectedWo.id, "Slitting")
        const results = await Promise.all(
          cards.map(async (c) => {
            try {
              const rolls = await getLoadedRolls(c.id)
              return rolls.map((roll) => ({
                jobCardNumber: c.jobCardNumber,
                jobCardId: c.id,
                roll,
              }))
            } catch {
              return [] as { jobCardNumber: string; jobCardId: number; roll: CurrentRoll }[]
            }
          })
        )
        if (!cancelled) {
          const loaded = results.flat()
          setSlittingLoadedRolls(loaded)
          if (loaded.length > 0) {
            const first = loaded[0]
            try {
              const parent = await getRollsStockById(first.roll.id)
              if (!cancelled) {
                setSlittingAddRollForm((prev) => {
                  if (prev?.roll.id === first.roll.id) {
                    return {
                      ...withFreshLoadedRoll(prev, first),
                      parent: { gradeId: parent.gradeId ?? prev.parent.gradeId },
                    }
                  }
                  return {
                    jobCardNumber: first.jobCardNumber,
                    jobCardId: first.jobCardId,
                    roll: first.roll,
                    parent: { gradeId: parent.gradeId },
                    micron: first.roll.micron != null ? String(first.roll.micron) : "",
                    size: first.roll.size != null ? String(first.roll.size) : "",
                    gsm: "",
                    mcSpeed: "",
                    noOfRolls: "1",
                    meter: "",
                    trimWastage: "0",
                    laminationWastage: "0",
                    slitterWastage: "0",
                    eclWastage: "0",
                    printedWastage: "0",
                    wastage: "0",
                    balanceweight: "",
                    operatorName: "",
                    shift: "A",
                    machineId: "",
                  }
                })
              }
            } catch {
              if (!cancelled) {
                setSlittingAddRollForm(null)
              }
            }
          } else {
            setSlittingAddRollForm(null)
          }
        }
      } catch {
        if (!cancelled) {
          setSlittingLoadedRolls([])
          setSlittingAddRollForm(null)
        }
      } finally {
        if (!cancelled) setSlittingRollsLoading(false)
      }
    }
    run()
    return () => {
      cancelled = true
    }
  }, [slittingSelectedWo?.id, slittingRollsRefreshKey])

  // Reset committed state and child rolls when switching work order
  useEffect(() => {
    setPrintingFormCommittedForRollId(null)
    setPrintingChildRollsFromDb([])
    setFloorPrintingBarcode("")
    setFloorPrintingBarcodeError(null)
    setFloorPrintingRmPickerOpen(false)
    setFloorPrintingRmRolls([])
    setFloorPrintingRmRollsError(null)
  }, [printingSelectedWo])

  // Reset inspection committed state and child rolls when switching work order
  useEffect(() => {
    setInspectionFormCommittedForRollId(null)
    setInspectionChildRollsFromDb([])
    setFloorInspectionBarcode("")
    setFloorInspectionBarcodeError(null)
    setFloorInspectionWipPickerOpen(false)
    setFloorInspectionWipRolls([])
    setFloorInspectionWipRollsError(null)
  }, [inspectionSelectedWo])

  // Reset ECL committed state and child rolls when switching work order
  useEffect(() => {
    setEclFormCommittedForRollId(null)
    setEclChildRollsFromDb([])
  }, [eclSelectedWo])

  // Reset Lamination committed state and child rolls when switching work order
  useEffect(() => {
    setLaminationFormCommittedForRollId(null)
    setLaminationChildRollsFromDb([])
  }, [laminationSelectedWo])

  // Reset Slitting child rolls when switching work order
  useEffect(() => {
    setSlittingChildRollsFromDb([])
  }, [slittingSelectedWo])

  // Fetch produced rolls (WIP printed) for selected work order from DB.
  useEffect(() => {
    if (!printingSelectedWo) {
      setPrintingChildRollsFromDb([])
      return
    }
    let cancelled = false
    setPrintingChildRollsLoading(true)
    getRollsStockByWorkOrder(printingSelectedWo.id, "wip_printed")
      .then((rows) => {
        if (!cancelled) setPrintingChildRollsFromDb(rows)
      })
      .catch(() => {
        if (!cancelled) setPrintingChildRollsFromDb([])
      })
      .finally(() => {
        if (!cancelled) setPrintingChildRollsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [printingSelectedWo?.id])

  // Fetch produced rolls (WIP inspection) for selected work order from DB.
  useEffect(() => {
    if (!inspectionSelectedWo) {
      setInspectionChildRollsFromDb([])
      return
    }
    let cancelled = false
    setInspectionChildRollsLoading(true)
    getRollsStockByWorkOrder(inspectionSelectedWo.id, "wip_inspection")
      .then((rows) => {
        if (!cancelled) setInspectionChildRollsFromDb(rows)
      })
      .catch(() => {
        if (!cancelled) setInspectionChildRollsFromDb([])
      })
      .finally(() => {
        if (!cancelled) setInspectionChildRollsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [inspectionSelectedWo?.id])

  // Fetch produced rolls (WIP ECL) for selected work order from DB.
  useEffect(() => {
    if (!eclSelectedWo) {
      setEclChildRollsFromDb([])
      return
    }
    let cancelled = false
    setEclChildRollsLoading(true)
    getRollsStockByWorkOrder(eclSelectedWo.id, "wip_ecl")
      .then((rows) => {
        if (!cancelled) setEclChildRollsFromDb(rows)
      })
      .catch(() => {
        if (!cancelled) setEclChildRollsFromDb([])
      })
      .finally(() => {
        if (!cancelled) setEclChildRollsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [eclSelectedWo?.id])

  // Fetch produced rolls (WIP lamination) for selected work order from DB.
  useEffect(() => {
    if (!laminationSelectedWo) {
      setLaminationChildRollsFromDb([])
      return
    }
    let cancelled = false
    setLaminationChildRollsLoading(true)
    getRollsStockByWorkOrder(laminationSelectedWo.id, "wip_lamination")
      .then((rows) => {
        if (!cancelled) setLaminationChildRollsFromDb(rows)
      })
      .catch(() => {
        if (!cancelled) setLaminationChildRollsFromDb([])
      })
      .finally(() => {
        if (!cancelled) setLaminationChildRollsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [laminationSelectedWo?.id])

  // Finished slit rolls stay on the work order after the parent is consumed.
  useEffect(() => {
    if (!slittingSelectedWo) {
      setSlittingChildRollsFromDb([])
      return
    }
    let cancelled = false
    setSlittingChildRollsLoading(true)
    getRollsStockByWorkOrder(slittingSelectedWo.id, "finished_goods")
      .then((rows) => {
        if (!cancelled) setSlittingChildRollsFromDb(rows)
      })
      .catch(() => {
        if (!cancelled) setSlittingChildRollsFromDb([])
      })
      .finally(() => {
        if (!cancelled) setSlittingChildRollsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [slittingSelectedWo?.id, slittingRollsRefreshKey])

  // Fetch WIP templates when on Floor Printing/Inspection/ECL/Lamination/Slitting view (for Print button)
  useEffect(() => {
    if (
      !isFloorUser ||
      (floorView !== "printing" &&
        floorView !== "inspection" &&
        floorView !== "ecl" &&
        floorView !== "lamination" &&
        floorView !== "slitting")
    )
      return
    getAllTemplates(0, 200)
      .then((data) => {
        const printing = data.find((template) => template.defaultForm === "wip-printing")
        const inspection = data.find((template) => template.defaultForm === "wip-inspection")
        setWipPrintingTemplate(printing ?? null)
        setWipInspectionTemplate(inspection ?? printing ?? null)
      })
      .catch(() => {
        setWipPrintingTemplate(null)
        setWipInspectionTemplate(null)
      })
  }, [isFloorUser, floorView])

  // Scale reading stays in the header. Output weight is entered by the operator.
  useEffect(() => {
    if (printingAddRollForm && scaleWeight != null) {
      setPrintingAddRollForm((prev) =>
        prev ? { ...prev, grossweight: String(scaleWeight) } : null
      )
    }
  }, [scaleWeight])

  useEffect(() => {
    if (!isFloorUser) return
    const selectedId = (department: FloorDepartmentId, selected: { id: number } | null) =>
      selected?.id ?? pendingWorkOrderIds.current[department] ?? null
    writeFloorDrafts({
      floorView,
      selectedWorkOrderIds: {
        printing: selectedId("printing", printingSelectedWo),
        inspection: selectedId("inspection", inspectionSelectedWo),
        ecl: selectedId("ecl", eclSelectedWo),
        lamination: selectedId("lamination", laminationSelectedWo),
        slitting: selectedId("slitting", slittingSelectedWo),
      },
      forms: {
        printing: printingAddRollForm,
        inspection: inspectionAddRollForm,
        ecl: eclAddRollForm,
        lamination: laminationAddRollForm,
        slitting: slittingAddRollForm,
      },
    })
  }, [
    isFloorUser,
    floorView,
    printingSelectedWo,
    inspectionSelectedWo,
    eclSelectedWo,
    laminationSelectedWo,
    slittingSelectedWo,
    printingAddRollForm,
    inspectionAddRollForm,
    eclAddRollForm,
    laminationAddRollForm,
    slittingAddRollForm,
  ])

  // Printing department: home screen is the Work Order screen
  if (isPrintingUser) {
    return <WorkOrder />
  }

  // Floor department: dedicated home with department tiles; Work Order create is on Printing and in the sidebar
  if (isFloorUser) {
    const floorViewLabel = floorView !== null
      ? floorDepartmentBlocks.find((block) => block.id === floorView)?.label ?? floorView
      : null

    return (
      <FloorShell
        isMobile={isMobile}
        sidebarState={sidebarState}
        floorView={floorView}
        floorViewLabel={floorViewLabel}
        userName={user?.username}
        onBackToDepartments={() => setFloorView(null)}
        scaleWeight={scaleWeight}
        scaleWeightError={scaleWeightError}
        printerName={printerName}
        printerAvailable={printerAvailable}
        websocketConnected={websocketConnected}
        needsConnect={needsConnect}
        connectingPrinter={connecting}
        printers={printers}
        onSelectPrinter={selectPrinter}
        onConnectPrinter={() => {
          void connectPrinter()
        }}
        printingPrintStatus={printingPrintStatus}
      >
          {floorView === null ? (
            <FloorDepartmentGrid onSelect={setFloorView} />
          ) : (
            /* In-place page for selected department (title bar and bottom bar unchanged) */
            <div className={(floorView === "printing" || floorView === "inspection" || floorView === "ecl" || floorView === "lamination" || floorView === "slitting" || floorView === "coil" || floorView === "dispatch") ? "space-y-4 w-full" : "space-y-4 max-w-4xl"}>
                {(floorView === "printing" && printingSelectedWo) ||
                (floorView === "inspection" && inspectionSelectedWo) ||
                (floorView === "ecl" && eclSelectedWo) ||
                (floorView === "lamination" && laminationSelectedWo) ||
                (floorView === "slitting" && slittingSelectedWo) ? (
                  (() => {
                    const selectedWo =
                      floorView === "printing"
                        ? printingSelectedWo
                        : floorView === "inspection"
                          ? inspectionSelectedWo
                          : floorView === "ecl"
                            ? eclSelectedWo
                            : floorView === "lamination"
                              ? laminationSelectedWo
                              : slittingSelectedWo
                    const routing = selectedWo?.itemRouting ?? []
                    return (
                  <div className="flex items-center gap-3">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="gap-2 -ml-2 shrink-0"
                      onClick={() => {
                        if (floorView === "printing") setPrintingSelectedWo(null)
                        else if (floorView === "inspection") setInspectionSelectedWo(null)
                        else if (floorView === "ecl") setEclSelectedWo(null)
                        else if (floorView === "lamination") setLaminationSelectedWo(null)
                        else if (floorView === "slitting") setSlittingSelectedWo(null)
                      }}
                    >
                      <ArrowLeft className="h-4 w-4" />
                      Work Order - #
                      {selectedWo?.woNumber ?? String(selectedWo?.id ?? "")}
                    </Button>
                    <div
                      className="self-stretch w-px bg-gray-300 dark:bg-gray-600 shrink-0"
                      aria-hidden
                    />
                    <div className="space-y-0.5 text-left min-w-0">
                      <p className="text-sm text-gray-600 dark:text-gray-400">
                        Customer — {selectedWo?.partyName ?? "—"}
                      </p>
                      <p className="text-sm text-gray-600 dark:text-gray-400">
                        Variety — {selectedWo?.itemName ?? "—"}
                      </p>
                    </div>
                    <div
                      className="self-stretch w-px bg-gray-300 dark:bg-gray-600 shrink-0"
                      aria-hidden
                    />
                    <div className="space-y-0.5 text-left min-w-0">
                      <p className="text-sm text-gray-600 dark:text-gray-400">Routing</p>
                      {routing.length === 0 ? (
                        <p className="text-sm text-gray-600 dark:text-gray-400">—</p>
                      ) : (
                        <p className="text-sm text-gray-600 dark:text-gray-400">
                          {routing
                            .map((step) => `${step.sno} ${step.operation}`)
                            .join(" → ")}
                        </p>
                      )}
                    </div>
                  </div>
                    )
                  })()
                ) : null}
                {floorView === "printing" ? (
                  <PrintingPanel
                    printingSelectedWo={printingSelectedWo}
                    printingRollsLoading={printingRollsLoading}
                    printingLoadedRolls={printingLoadedRolls}
                    setPrintingLoadedRolls={setPrintingLoadedRolls}
                    printingCreateChildLoading={printingCreateChildLoading}
                    setPrintingCreateChildLoading={setPrintingCreateChildLoading}
                    setPrintingCreateChildMessage={setPrintingCreateChildMessage}
                    getRollsStockById={getRollsStockById}
                    setPrintingAddRollEditingField={setPrintingAddRollEditingField}
                    scaleWeight={scaleWeight}
                    setPrintingAddRollForm={setPrintingAddRollForm}
                    printingAddRollForm={printingAddRollForm}
                    printingChildRollsLoading={printingChildRollsLoading}
                    printingProducedTotals={printingProducedTotals}
                    printingChildRollsFromDb={printingChildRollsFromDb}
                    printingProducedRollColumns={printingProducedRollColumns}
                    printingProducedEditRoll={printingProducedEditRoll}
                    setPrintingProducedEditRoll={setPrintingProducedEditRoll}
                    refreshPrintingProducedRolls={refreshPrintingProducedRolls}
                    printingFormCommittedForRollId={printingFormCommittedForRollId}
                    wipPrintingTemplate={wipPrintingTemplate}
                    createPrintJob={createPrintJob}
                    getPrintJob={getPrintJob}
                    setPrintingPrintStatus={setPrintingPrintStatus}
                    addPrintedRoll={addPrintedRoll}
                    setPrintingFormCommittedForRollId={setPrintingFormCommittedForRollId}
                    getRollsStockByWorkOrder={getRollsStockByWorkOrder}
                    setPrintingChildRollsFromDb={setPrintingChildRollsFromDb}
                    updateRollsStock={updateRollsStock}
                    setPrintingSelectedWo={setPrintingSelectedWo}
                    updateWorkOrder={updateWorkOrder}
                    setPrintingWorkOrders={setPrintingWorkOrders}
                    printingTracks={printingTracks}
                    setPrintingTracks={setPrintingTracks}
                    printingCreateChildMessage={printingCreateChildMessage}
                    printingLoading={printingLoading}
                    printingError={printingError}
                    printingWorkOrders={printingWorkOrders}
                    unloadFloorLoadedRoll={unloadFloorLoadedRoll}
                    floorPrintingBarcode={floorPrintingBarcode}
                    setFloorPrintingBarcode={setFloorPrintingBarcode}
                    floorPrintingBarcodeError={floorPrintingBarcodeError}
                    setFloorPrintingBarcodeError={setFloorPrintingBarcodeError}
                    floorPrintingBarcodeChecking={floorPrintingBarcodeChecking}
                    handleFloorPrintingBarcodeSubmit={handleFloorPrintingBarcodeSubmit}
                    floorPrintingRmPickerOpen={floorPrintingRmPickerOpen}
                    floorPrintingRmRolls={floorPrintingRmRolls}
                    floorPrintingRmRollsLoading={floorPrintingRmRollsLoading}
                    floorPrintingRmRollsError={floorPrintingRmRollsError}
                    floorPrintingRmStockColumns={floorPrintingRmStockColumns}
                    openFloorPrintingRmPicker={openFloorPrintingRmPicker}
                    closeFloorPrintingRmPicker={closeFloorPrintingRmPicker}
                    applyFloorPrintingFromBarcode={applyFloorPrintingFromBarcode}
                    setPrintingRollsRefreshKey={setPrintingRollsRefreshKey}
                  />
                ) : floorView === "inspection" ? (
                  <InspectionPanel
                    inspectionSelectedWo={inspectionSelectedWo}
                    inspectionRollsLoading={inspectionRollsLoading}
                    inspectionLoadedRolls={inspectionLoadedRolls}
                    setInspectionLoadedRolls={setInspectionLoadedRolls}
                    inspectionAddRollForm={inspectionAddRollForm}
                    inspectionCreateChildLoading={inspectionCreateChildLoading}
                    setInspectionCreateChildLoading={setInspectionCreateChildLoading}
                    setInspectionCreateChildMessage={setInspectionCreateChildMessage}
                    getRollsStockById={getRollsStockById}
                    setInspectionAddRollEditingField={setInspectionAddRollEditingField}
                    scaleWeight={scaleWeight}
                    setInspectionAddRollForm={setInspectionAddRollForm}
                    inspectionChildRollsLoading={inspectionChildRollsLoading}
                    inspectionChildRollsFromDb={inspectionChildRollsFromDb}
                    wipInspectionTemplate={wipInspectionTemplate}
                    createPrintJob={createPrintJob}
                    getPrintJob={getPrintJob}
                    setPrintingPrintStatus={setPrintingPrintStatus}
                    inspectionFormCommittedForRollId={inspectionFormCommittedForRollId}
                    inspectionAddRollEditingField={inspectionAddRollEditingField}
                    addInspectionRoll={addInspectionRoll}
                    setInspectionFormCommittedForRollId={setInspectionFormCommittedForRollId}
                    setInspectionChildRollsFromDb={setInspectionChildRollsFromDb}
                    updateRollsStock={updateRollsStock}
                    setInspectionRollsRefreshKey={setInspectionRollsRefreshKey}
                    inspectionCreateChildMessage={inspectionCreateChildMessage}
                    floorInspectionBarcode={floorInspectionBarcode}
                    setFloorInspectionBarcode={setFloorInspectionBarcode}
                    setFloorInspectionBarcodeError={setFloorInspectionBarcodeError}
                    floorInspectionBarcodeChecking={floorInspectionBarcodeChecking}
                    handleFloorInspectionBarcodeSubmit={handleFloorInspectionBarcodeSubmit}
                    floorInspectionWipRollsLoading={floorInspectionWipRollsLoading}
                    openFloorInspectionWipPicker={openFloorInspectionWipPicker}
                    floorInspectionBarcodeError={floorInspectionBarcodeError}
                    floorInspectionWipPickerOpen={floorInspectionWipPickerOpen}
                    closeFloorInspectionWipPicker={closeFloorInspectionWipPicker}
                    floorInspectionWipRollsError={floorInspectionWipRollsError}
                    floorInspectionWipStockColumns={floorInspectionWipStockColumns}
                    floorInspectionWipRolls={floorInspectionWipRolls}
                    applyFloorInspectionFromBarcode={applyFloorInspectionFromBarcode}
                    inspectionLoading={inspectionLoading}
                    inspectionError={inspectionError}
                    inspectionWorkOrders={inspectionWorkOrders}
                    setInspectionSelectedWo={setInspectionSelectedWo}
                    getRollsStockByWorkOrder={getRollsStockByWorkOrder}
                    unloadFloorLoadedRoll={unloadFloorLoadedRoll}
                    onSkipWorkOrder={skipInspectionWorkOrder}
                  />
                ) : floorView === "ecl" ? (
                  <EclPanel
                    eclSelectedWo={eclSelectedWo}
                    eclRollsLoading={eclRollsLoading}
                    eclLoadedRolls={eclLoadedRolls}
                    eclAddRollForm={eclAddRollForm}
                    eclCreateChildLoading={eclCreateChildLoading}
                    setEclCreateChildLoading={setEclCreateChildLoading}
                    setEclCreateChildMessage={setEclCreateChildMessage}
                    getRollsStockById={getRollsStockById}
                    setEclAddRollEditingField={setEclAddRollEditingField}
                    scaleWeight={scaleWeight}
                    setEclAddRollForm={setEclAddRollForm}
                    eclChildRollsLoading={eclChildRollsLoading}
                    eclChildRollsFromDb={eclChildRollsFromDb}
                    wipPrintingTemplate={wipPrintingTemplate}
                    createPrintJob={createPrintJob}
                    getPrintJob={getPrintJob}
                    setPrintingPrintStatus={setPrintingPrintStatus}
                    eclFormCommittedForRollId={eclFormCommittedForRollId}
                    eclAddRollEditingField={eclAddRollEditingField}
                    addEclRoll={addEclRoll}
                    setEclFormCommittedForRollId={setEclFormCommittedForRollId}
                    setEclChildRollsFromDb={setEclChildRollsFromDb}
                    getRollsStockByWorkOrder={getRollsStockByWorkOrder}
                    setEclRollsRefreshKey={setEclRollsRefreshKey}
                    eclCreateChildMessage={eclCreateChildMessage}
                    floorEclBarcode={floorEclBarcode}
                    setFloorEclBarcode={setFloorEclBarcode}
                    setFloorEclBarcodeError={setFloorEclBarcodeError}
                    floorEclBarcodeChecking={floorEclBarcodeChecking}
                    handleFloorEclBarcodeSubmit={handleFloorEclBarcodeSubmit}
                    floorEclWipRollsLoading={floorEclWipRollsLoading}
                    openFloorEclWipPicker={openFloorEclWipPicker}
                    floorEclBarcodeError={floorEclBarcodeError}
                    floorEclWipPickerOpen={floorEclWipPickerOpen}
                    closeFloorEclWipPicker={closeFloorEclWipPicker}
                    floorEclWipRollsError={floorEclWipRollsError}
                    floorEclWipStockColumns={floorEclWipStockColumns}
                    floorEclWipRolls={floorEclWipRolls}
                    floorEclRmPickerOpen={floorEclRmPickerOpen}
                    closeFloorEclRmPicker={closeFloorEclRmPicker}
                    floorEclRmRollsLoading={floorEclRmRollsLoading}
                    floorEclRmRollsError={floorEclRmRollsError}
                    floorEclRmStockColumns={floorEclRmStockColumns}
                    floorEclRmRolls={floorEclRmRolls}
                    openFloorEclRmPicker={openFloorEclRmPicker}
                    floorEclDetailWipBarcode={floorEclDetailWipBarcode}
                    setFloorEclDetailWipBarcode={setFloorEclDetailWipBarcode}
                    floorEclDetailRmBarcode={floorEclDetailRmBarcode}
                    setFloorEclDetailRmBarcode={setFloorEclDetailRmBarcode}
                    applyFloorEclFromBarcode={applyFloorEclFromBarcode}
                    getEclParentRole={getEclParentRole}
                    eclLoading={eclLoading}
                    eclError={eclError}
                    eclWorkOrders={eclWorkOrders}
                    setEclSelectedWo={setEclSelectedWo}
                    getRollsStockByParentIds={getRollsStockByParentIds}
                    unloadFloorLoadedRoll={unloadFloorLoadedRoll}
                    onSkipWorkOrder={skipEclWorkOrder}
                  />
                ) : floorView === "lamination" ? (
                  <LaminationPanel
                    laminationSelectedWo={laminationSelectedWo}
                    laminationRollsLoading={laminationRollsLoading}
                    laminationLoadedRolls={laminationLoadedRolls}
                    laminationAddRollForm={laminationAddRollForm}
                    laminationCreateChildLoading={laminationCreateChildLoading}
                    setLaminationCreateChildLoading={setLaminationCreateChildLoading}
                    setLaminationCreateChildMessage={setLaminationCreateChildMessage}
                    setLaminationAddRollForm={setLaminationAddRollForm}
                    laminationChildRollsLoading={laminationChildRollsLoading}
                    laminationChildRollsFromDb={laminationChildRollsFromDb}
                    wipPrintingTemplate={wipPrintingTemplate}
                    createPrintJob={createPrintJob}
                    getPrintJob={getPrintJob}
                    setPrintingPrintStatus={setPrintingPrintStatus}
                    laminationFormCommittedForRollId={laminationFormCommittedForRollId}
                    addLaminationRoll={addLaminationRoll}
                    setLaminationFormCommittedForRollId={setLaminationFormCommittedForRollId}
                    setLaminationChildRollsFromDb={setLaminationChildRollsFromDb}
                    getRollsStockByWorkOrder={getRollsStockByWorkOrder}
                    setLaminationRollsRefreshKey={setLaminationRollsRefreshKey}
                    laminationCreateChildMessage={laminationCreateChildMessage}
                    floorLaminationBarcode={floorLaminationBarcode}
                    setFloorLaminationBarcode={setFloorLaminationBarcode}
                    setFloorLaminationBarcodeError={setFloorLaminationBarcodeError}
                    floorLaminationBarcodeChecking={floorLaminationBarcodeChecking}
                    handleFloorLaminationBarcodeSubmit={handleFloorLaminationBarcodeSubmit}
                    floorLaminationWipRollsLoading={floorLaminationWipRollsLoading}
                    openFloorLaminationWipPicker={openFloorLaminationWipPicker}
                    floorLaminationBarcodeError={floorLaminationBarcodeError}
                    floorLaminationWipPickerOpen={floorLaminationWipPickerOpen}
                    closeFloorLaminationWipPicker={closeFloorLaminationWipPicker}
                    floorLaminationWipRollsError={floorLaminationWipRollsError}
                    floorLaminationWipStockColumns={floorLaminationWipStockColumns}
                    floorLaminationWipRolls={floorLaminationWipRolls}
                    floorLaminationRmPickerOpen={floorLaminationRmPickerOpen}
                    closeFloorLaminationRmPicker={closeFloorLaminationRmPicker}
                    floorLaminationRmRollsLoading={floorLaminationRmRollsLoading}
                    floorLaminationRmRollsError={floorLaminationRmRollsError}
                    floorLaminationRmStockColumns={floorLaminationRmStockColumns}
                    floorLaminationRmRolls={floorLaminationRmRolls}
                    openFloorLaminationRmPicker={openFloorLaminationRmPicker}
                    floorLaminationDetailWipBarcode={floorLaminationDetailWipBarcode}
                    setFloorLaminationDetailWipBarcode={setFloorLaminationDetailWipBarcode}
                    floorLaminationDetailRmBarcode={floorLaminationDetailRmBarcode}
                    setFloorLaminationDetailRmBarcode={setFloorLaminationDetailRmBarcode}
                    applyFloorLaminationFromBarcode={applyFloorLaminationFromBarcode}
                    getLaminationParentRole={getLaminationParentRole}
                    laminationLoading={laminationLoading}
                    laminationError={laminationError}
                    laminationWorkOrders={laminationWorkOrders}
                    setLaminationSelectedWo={setLaminationSelectedWo}
                    getRollsStockByParentIds={getRollsStockByParentIds}
                    unloadFloorLoadedRoll={unloadFloorLoadedRoll}
                    onSkipWorkOrder={skipLaminationWorkOrder}
                  />
                ) : floorView === "coil" ? (
                  <CoilPanel />
                ) : floorView === "dispatch" ? (
                  <DispatchPanel />
                ) : floorView === "slitting" ? (
                  <SlittingPanel
                    slittingSelectedWo={slittingSelectedWo}
                    slittingRollsLoading={slittingRollsLoading}
                    slittingLoadedRolls={slittingLoadedRolls}
                    slittingAddRollForm={slittingAddRollForm}
                    setSlittingAddRollForm={setSlittingAddRollForm}
                    slittingCreateChildLoading={slittingCreateChildLoading}
                    setSlittingCreateChildLoading={setSlittingCreateChildLoading}
                    setSlittingCreateChildMessage={setSlittingCreateChildMessage}
                    slittingChildRollsLoading={slittingChildRollsLoading}
                    slittingChildRollsFromDb={slittingChildRollsFromDb}
                    setSlittingChildRollsFromDb={setSlittingChildRollsFromDb}
                    wipPrintingTemplate={wipPrintingTemplate}
                    createPrintJob={createPrintJob}
                    getPrintJob={getPrintJob}
                    setPrintingPrintStatus={setPrintingPrintStatus}
                    consumeSlittingRoll={consumeSlittingRoll}
                    slittingCreateChildMessage={slittingCreateChildMessage}
                    floorSlittingBarcode={floorSlittingBarcode}
                    setFloorSlittingBarcode={setFloorSlittingBarcode}
                    setFloorSlittingBarcodeError={setFloorSlittingBarcodeError}
                    floorSlittingBarcodeChecking={floorSlittingBarcodeChecking}
                    handleFloorSlittingBarcodeSubmit={handleFloorSlittingBarcodeSubmit}
                    floorSlittingParentRollsLoading={floorSlittingParentRollsLoading}
                    openFloorSlittingParentPicker={openFloorSlittingParentPicker}
                    floorSlittingBarcodeError={floorSlittingBarcodeError}
                    floorSlittingParentPickerOpen={floorSlittingParentPickerOpen}
                    closeFloorSlittingParentPicker={closeFloorSlittingParentPicker}
                    floorSlittingParentRollsError={floorSlittingParentRollsError}
                    floorSlittingParentStockColumns={floorSlittingParentStockColumns}
                    floorSlittingParentRolls={floorSlittingParentRolls}
                    applyFloorSlittingFromBarcode={applyFloorSlittingFromBarcode}
                    slittingLoading={slittingLoading}
                    slittingError={slittingError}
                    slittingWorkOrders={slittingWorkOrders}
                    setSlittingSelectedWo={setSlittingSelectedWo}
                    getRollsStockByParentIds={getRollsStockByParentIds}
                    unloadFloorLoadedRoll={unloadFloorLoadedRoll}
                    onSkipWorkOrder={skipSlittingWorkOrder}
                    setSlittingRollsRefreshKey={setSlittingRollsRefreshKey}
                  />
                ) : (
                  <p className="text-sm text-gray-600 dark:text-gray-400 mt-2">
                    Select a department to continue.
                  </p>
                )}
            </div>
          )}
      </FloorShell>
    )
  }

  if (isStockUser) {
    return <StockDashboard onNavigate={navigate} />
  }

  if (homeDispatchOpen) {
    return (
      <div className="px-6 pt-6 pb-6 space-y-4">
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="gap-2 -ml-2"
            onClick={() => setHomeDispatchOpen(false)}
          >
            <ArrowLeft className="h-4 w-4" />
            Home
          </Button>
          <h1 className="text-xl font-bold">Dispatch</h1>
        </div>
        <DispatchPanel />
      </div>
    )
  }

  return (
    <GeneralDashboard
      isPrintingUser={isPrintingUser}
      onNavigate={navigate}
      onOpenDispatch={() => setHomeDispatchOpen(true)}
    />
  )
}
