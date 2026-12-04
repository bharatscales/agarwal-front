import { useCallback, useEffect, useMemo, useState } from "react"
import { useLocation } from "react-router-dom"
import type { ColumnDef } from "@tanstack/react-table"
import { Download, RefreshCw } from "lucide-react"
import * as XLSX from "xlsx"

import { ColumnHeader } from "@/components/column-header"
import { DataTable } from "@/components/data-table"
import {
  ReportTotalsBar,
  appendExcelTotals,
  formatKg,
  formatMeter,
  sumNumber,
  type ReportTotalItem,
} from "@/components/report-totals-bar"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { includesStringFilterFn } from "@/lib/table-filter-utils"
import {
  getProductionReport,
  type ProductionReportOperation,
  type ProductionReportRow,
} from "@/lib/production-report-api"

declare module "@tanstack/react-table" {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData, TValue> {
    exportTitle?: string
    exportDigits?: number | "meter"
  }
}

type ModuleConfig = {
  title: string
  description: string
  operation: ProductionReportOperation
}

function getConfigForPath(pathname: string): ModuleConfig {
  if (pathname.endsWith("/production-inspection")) {
    return {
      title: "Inspection Production Report",
      description: "Inspection job log: input, output, and wastage.",
      operation: "Inspection",
    }
  }
  if (pathname.endsWith("/production-ecl")) {
    return {
      title: "ECL Production Report",
      description: "Extrusion coating production log.",
      operation: "ECL",
    }
  }
  if (pathname.endsWith("/production-lamination")) {
    return {
      title: "Lamination Production Report",
      description: "Lamination production log with adhesive use.",
      operation: "Lamination",
    }
  }
  if (pathname.endsWith("/production-slitting")) {
    return {
      title: "Slitting Production Report",
      description: "Slitting production log with wastage break-up.",
      operation: "Slitting",
    }
  }
  return {
    title: "Printing Production Report",
    description: "Printing production log with input, output, and wastage.",
    operation: "Printing",
  }
}

function displayValue(value: unknown) {
  if (value == null || value === "") return "-"
  return String(value)
}

function displayNumber(value: unknown, digits = 2) {
  if (value == null || value === "") return "-"
  const n = Number(value)
  return Number.isNaN(n) ? "-" : n.toFixed(digits)
}

function displayMeter(value: unknown) {
  if (value == null || value === "") return "-"
  const n = Number(value)
  return Number.isNaN(n) || n <= 0 ? "-" : String(Math.round(n))
}

function formatDate(value?: string | null) {
  if (!value) return "-"
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return "-"
  const day = String(d.getDate()).padStart(2, "0")
  const month = String(d.getMonth() + 1).padStart(2, "0")
  const year = d.getFullYear()
  return `${day}.${month}.${year}`
}

function formatMonth(value?: string | null) {
  if (!value) return "-"
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return "-"
  return d.toLocaleString("en-US", { month: "long" }).toUpperCase()
}

function formatTime(value?: string | null) {
  if (!value) return "-"
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return "-"
  const hours = String(d.getHours()).padStart(2, "0")
  const minutes = String(d.getMinutes()).padStart(2, "0")
  return `${hours}:${minutes}`
}

function textCol(
  id: string,
  title: string,
  accessor: (row: ProductionReportRow) => unknown
): ColumnDef<ProductionReportRow> {
  return {
    id,
    accessorFn: accessor,
    meta: { exportTitle: title },
    header: ({ column }) => (
      <ColumnHeader title={title} column={column} placeholder={`Filter ${title.toLowerCase()}...`} compact />
    ),
    cell: ({ row }) => <div className="text-xs whitespace-nowrap">{displayValue(accessor(row.original))}</div>,
    filterFn: includesStringFilterFn,
  }
}

function numCol(
  id: string,
  title: string,
  accessor: (row: ProductionReportRow) => unknown,
  digits = 2
): ColumnDef<ProductionReportRow> {
  return {
    id,
    accessorFn: accessor,
    meta: { exportTitle: title, exportDigits: digits },
    header: ({ column }) => (
      <ColumnHeader title={title} column={column} placeholder={`Filter ${title.toLowerCase()}...`} compact />
    ),
    cell: ({ row }) => (
      <div className="text-xs whitespace-nowrap tabular-nums">{displayNumber(accessor(row.original), digits)}</div>
    ),
    filterFn: includesStringFilterFn,
  }
}

function exportCellValue(value: unknown, digits?: number | "meter") {
  if (value == null || value === "") return "-"
  if (digits === "meter") return displayMeter(value)
  if (typeof digits === "number") {
    const n = Number(value)
    return Number.isNaN(n) ? "-" : Number(n.toFixed(digits))
  }
  return String(value)
}

function columnAccessorFn(col: ColumnDef<ProductionReportRow>) {
  if ("accessorFn" in col && typeof col.accessorFn === "function") {
    return col.accessorFn as (row: ProductionReportRow, index: number) => unknown
  }
  return null
}

function totalsForProduction(
  operation: ProductionReportOperation,
  rows: ProductionReportRow[]
): ReportTotalItem[] {
  const totalRolls = rows.length
  const sum = (pick: (row: ProductionReportRow) => unknown) => sumNumber(rows, pick)

  switch (operation) {
    case "Inspection":
      return [
        { label: "Total Rolls", value: String(totalRolls) },
        { label: "Total Print Input", value: formatKg(sum((r) => r.wipInputWeight ?? r.parentNetweight)) },
        { label: "Total Print Output", value: formatKg(sum((r) => r.netweight)) },
        { label: "Total Wastage", value: formatKg(sum((r) => r.wastage)) },
      ]
    case "ECL":
      return [
        { label: "Total Rolls", value: String(totalRolls) },
        { label: "Total Print Inp", value: formatKg(sum((r) => r.wipInputWeight)) },
        { label: "Total Input Second", value: formatKg(sum((r) => r.rmInputWeight)) },
        { label: "Total Output", value: formatKg(sum((r) => r.netweight)) },
        { label: "Total ECL We", value: formatKg(sum((r) => r.eclOutputWastage ?? r.eclWastage)) },
      ]
    case "Lamination":
      return [
        { label: "Total Rolls", value: String(totalRolls) },
        { label: "Total Print Input", value: formatKg(sum((r) => r.wipInputWeight)) },
        { label: "Total 2nd Layer", value: formatKg(sum((r) => r.rmInputWeight)) },
        { label: "Total Output", value: formatKg(sum((r) => r.netweight)) },
        { label: "Total Prod Meter", value: formatMeter(sum((r) => r.meter)) },
      ]
    case "Slitting":
      return [
        { label: "Total Rolls", value: String(totalRolls) },
        { label: "Total Roll Wt", value: formatKg(sum((r) => r.netweight)) },
        { label: "Total Lam Wastage", value: formatKg(sum((r) => r.laminationWastage)) },
        { label: "Total Slitter Wastage", value: formatKg(sum((r) => r.slitterWastage)) },
        { label: "Total Prod Mtr", value: formatMeter(sum((r) => r.meter)) },
      ]
    default:
      return [
        { label: "Total Rolls", value: String(totalRolls) },
        { label: "Total Print Input", value: formatKg(sum((r) => r.wipInputWeight ?? r.parentNetweight)) },
        { label: "Total Print Output", value: formatKg(sum((r) => r.netweight)) },
        { label: "Total Plain Westage", value: formatKg(sum((r) => r.plainWastage)) },
        { label: "Total Lam West", value: formatKg(sum((r) => r.laminationWastage)) },
      ]
  }
}

function downloadProductionReportExcel(
  fileStem: string,
  columns: ColumnDef<ProductionReportRow>[],
  rows: ProductionReportRow[],
  totals: ReportTotalItem[]
) {
  const exportCols = columns
    .filter((col) => col.id !== "select" && Boolean(col.meta?.exportTitle))
    .map((col, index) => ({
      title: col.meta?.exportTitle ?? col.id ?? `Column ${index + 1}`,
      digits: col.meta?.exportDigits,
      accessorFn: columnAccessorFn(col),
    }))
  const headers = exportCols.map((col) => col.title)
  const aoa: (string | number)[][] = [
    headers,
    ...rows.map((row, rowIndex) =>
      exportCols.map((col) => {
        const raw = col.accessorFn ? col.accessorFn(row, rowIndex) : null
        return exportCellValue(raw, col.digits)
      })
    ),
  ]
  appendExcelTotals(aoa, totals, 0, 1)
  const worksheet = XLSX.utils.aoa_to_sheet(aoa.length > 1 || headers.length ? aoa : [[]])
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, worksheet, "Report")
  const dateStamp = new Date().toISOString().slice(0, 10)
  XLSX.writeFile(workbook, `${fileStem}-${dateStamp}.xlsx`)
}

function printingColumns(): ColumnDef<ProductionReportRow>[] {
  return [
    textCol("date", "Date", (r) => formatDate(r.producedAt ?? r.startedAt)),
    textCol("month", "Month", (r) => formatMonth(r.producedAt ?? r.startedAt)),
    textCol("machine", "Machine", (r) => r.machineName),
    textCol("operator", "Operator", (r) => r.operatorName),
    textCol("batchNo", "Batch NO", (r) => r.woNumber),
    textCol("jobName", "JOB NAME", (r) => r.itemName),
    textCol("shift", "Shift", (r) => r.shift),
    numCol("filmSize", "Film Size", (r) => r.size, 0),
    numCol("mic", "Mic", (r) => r.micron, 0),
    textCol("structure", "Structure", (r) => r.structure),
    numCol("inkGsm", "Ink GSM", (r) => r.inkGsm),
    numCol("printInput", "Print Input", (r) => r.wipInputWeight ?? r.parentNetweight),
    numCol("printOutput", "Print Output", (r) => r.netweight),
    numCol("settingWastage", "Setting Westage", () => null),
    numCol("plainWastage", "Plain Westage", (r) => r.plainWastage),
    numCol("lamWest", "Lam West", (r) => r.laminationWastage),
    numCol("inspWest", "Insp West", () => null),
    textCol("remarks", "Remarks", (r) => r.remark),
    textCol("actStart", "Act Start Time 1", (r) => formatTime(r.startedAt)),
    textCol("actEnd", "Act end time 1", (r) => formatTime(r.finishedAt ?? r.producedAt)),
  ]
}

function inspectionColumns(): ColumnDef<ProductionReportRow>[] {
  return [
    textCol("date", "DATE", (r) => formatDate(r.producedAt ?? r.startedAt)),
    textCol("month", "MONTH", (r) => formatMonth(r.producedAt ?? r.startedAt)),
    textCol("machine", "Machine", (r) => r.machineName),
    textCol("operator", "Operator", (r) => r.operatorName),
    textCol("shift", "Shift", (r) => r.shift),
    textCol("batchCode", "Batch Code", (r) => r.woNumber),
    textCol("jobName", "Job Name", (r) => r.itemName),
    numCol("printInput", "Print Input", (r) => r.wipInputWeight ?? r.parentNetweight),
    numCol("printOutput", "Print Output", (r) => r.netweight),
    numCol("wastage", "Wastage", (r) => r.wastage),
    textCol("remark", "Remark", (r) => r.remark ?? r.wastageReason),
    numCol("totalPrintOutput", "Total Print Output", (r) => r.netweight),
  ]
}

function eclColumns(): ColumnDef<ProductionReportRow>[] {
  return [
    textCol("date", "Date", (r) => formatDate(r.producedAt ?? r.startedAt)),
    textCol("month", "MONTH", (r) => formatMonth(r.producedAt ?? r.startedAt)),
    textCol("machine", "Machine", (r) => r.machineName),
    textCol("operator", "Operator", (r) => r.operatorName),
    textCol("shift", "Shift", (r) => r.shift),
    textCol("batch", "Batch", (r) => r.woNumber),
    textCol("jobName", "Job Name", (r) => r.itemName),
    numCol("size", "Size", (r) => r.size, 0),
    numCol("mic", "Mic", (r) => r.micron, 0),
    numCol("ecl", "ECL", (r) => r.inkGsm),
    textCol("structure", "Structure", (r) => r.structure),
    numCol("gsm", "GSM", (r) => r.gsm),
    textCol("section", "Section", () => "-"),
    numCol("printInp", "Print Inp", (r) => r.wipInputWeight),
    numCol("inputSecond", "Input Second", (r) => r.rmInputWeight),
    numCol("output", "Output", (r) => r.netweight),
    numCol("eclWe", "ECL We", (r) => r.eclOutputWastage ?? r.eclWastage),
    numCol("trimWes", "Trim Wes", (r) => r.trimWastage),
    numCol("lump", "Lump", (r) => r.lumpsWastage),
    numCol("plainWes", "Plain Wes", (r) => r.plainWastage),
    numCol("printWestage", "Print Westage", (r) => r.printedWastage),
  ]
}

function laminationColumns(): ColumnDef<ProductionReportRow>[] {
  return [
    textCol("date", "Date", (r) => formatDate(r.producedAt ?? r.startedAt)),
    textCol("month", "MONTH", (r) => formatMonth(r.producedAt ?? r.startedAt)),
    textCol("operator", "Operator", (r) => r.operatorName),
    textCol("shift", "Shift", (r) => r.shift),
    textCol("machine", "Machine", (r) => r.machineName),
    textCol("jobCode", "Job Code", (r) => r.woNumber),
    textCol("jobName", "Job Name", (r) => r.itemName),
    textCol("ply", "PLY", (r) => (r.ply != null ? String(r.ply) : null)),
    numCol("size", "SIZE", (r) => r.size, 0),
    numCol("mic", "Mic", (r) => r.micron, 0),
    textCol("structure", "Structure", (r) => r.structure),
    numCol("ncoUse", "NCO USE", (r) => r.adhesiveNco),
    numCol("ohUse", "OH USE", (r) => r.adhesiveOh),
    textCol("adhesiveU", "ADHESIVE U", () => "-"),
    numCol("coatingGsm", "COATING GSM", (r) => r.coatingGsm),
    numCol("gsm", "GSM", (r) => r.gsm),
    textCol("printEc", "Print/EC", () => "-"),
    numCol("printInput", "Print Input", (r) => r.wipInputWeight),
    numCol("secondLayer", "2nd Layer", (r) => r.rmInputWeight),
    numCol("output", "Output", (r) => r.netweight),
    numCol("printWastage", "Print Wastage", (r) => r.printedWastage),
    numCol("plainWastage", "Plain Wastage", (r) => r.plainWastage),
    numCol("eclW", "ECL W", (r) => r.eclWastage),
    numCol("lamWastage", "Lam Wastage", (r) => r.laminationWastage),
    {
      id: "prodMeter",
      accessorFn: (r) => r.meter,
      meta: { exportTitle: "Prod Meter", exportDigits: "meter" },
      header: ({ column }) => (
        <ColumnHeader title="Prod Meter" column={column} placeholder="Filter prod meter..." compact />
      ),
      cell: ({ row }) => <div className="text-xs tabular-nums">{displayMeter(row.original.meter)}</div>,
      filterFn: includesStringFilterFn,
    },
  ]
}

function slittingColumns(): ColumnDef<ProductionReportRow>[] {
  return [
    textCol("machine", "Machine", (r) => r.machineName),
    textCol("operator", "Operator", (r) => r.operatorName),
    textCol("shift", "Shift", (r) => r.shift),
    textCol("batchCode", "Batch Code", (r) => r.woNumber),
    textCol("jobName", "JOB Name", (r) => r.itemName),
    numCol("mcSpeed", "MC Speed", (r) => r.mcSpeed, 0),
    numCol("size", "Size", (r) => r.size, 0),
    numCol("gsm", "GSM", (r) => r.gsm),
    numCol("noOfRoll", "No. of Roll", (r) => r.noOfCuts, 0),
    numCol("rollWt", "Roll Wt", (r) => r.netweight),
    numCol("lamWastage", "Lam Wastage", (r) => r.laminationWastage),
    numCol("slitterWastage", "Slitter Wastage", (r) => r.slitterWastage),
    numCol("trimWastage", "Trim Wastage", (r) => r.trimWastage),
    numCol("extrusion", "Extrusion", (r) => r.eclWastage),
    numCol("printing", "Printing", (r) => r.printedWastage),
    {
      id: "prodMtr",
      accessorFn: (r) => r.meter,
      meta: { exportTitle: "Prod Mtr", exportDigits: "meter" },
      header: ({ column }) => (
        <ColumnHeader title="Prod Mtr" column={column} placeholder="Filter prod mtr..." compact />
      ),
      cell: ({ row }) => <div className="text-xs tabular-nums">{displayMeter(row.original.meter)}</div>,
      filterFn: includesStringFilterFn,
    },
  ]
}

const selectColumn: ColumnDef<ProductionReportRow> = {
  id: "select",
  header: ({ table }) => (
    <Checkbox
      checked={
        table.getIsAllPageRowsSelected() ||
        (table.getIsSomePageRowsSelected() && "indeterminate")
      }
      onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
      aria-label="Select all"
      className="translate-y-[1px]"
    />
  ),
  cell: ({ row }) => (
    <Checkbox
      checked={row.getIsSelected()}
      onCheckedChange={(value) => row.toggleSelected(!!value)}
      aria-label="Select row"
      className="translate-y-[1px]"
    />
  ),
  enableSorting: false,
  enableHiding: false,
}

function columnsForOperation(operation: ProductionReportOperation): ColumnDef<ProductionReportRow>[] {
  const body = (() => {
    switch (operation) {
      case "Inspection":
        return inspectionColumns()
      case "ECL":
        return eclColumns()
      case "Lamination":
        return laminationColumns()
      case "Slitting":
        return slittingColumns()
      default:
        return printingColumns()
    }
  })()
  return [selectColumn, ...body]
}

export default function ProductionReport() {
  const location = useLocation()
  const { title, description, operation } = getConfigForPath(location.pathname)
  const [rows, setRows] = useState<ProductionReportRow[]>([])
  const [selectedRows, setSelectedRows] = useState<ProductionReportRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tableKey, setTableKey] = useState(0)

  const columns = useMemo(() => columnsForOperation(operation), [operation])
  const exportFileStem = useMemo(
    () => title.replace(/\s+/g, "-").replace(/[^a-zA-Z0-9-_]/g, ""),
    [title]
  )
  const handleSelectedRowsChange = useCallback((next: ProductionReportRow[]) => {
    setSelectedRows(next)
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await getProductionReport(operation)
      setRows(data)
      setSelectedRows([])
      setTableKey((key) => key + 1)
    } catch {
      setRows([])
      setSelectedRows([])
      setError("Failed to load production report.")
    } finally {
      setLoading(false)
    }
  }, [operation])

  useEffect(() => {
    void load()
  }, [load])

  const exportRows = selectedRows.length > 0 ? selectedRows : rows
  const totals = useMemo(() => totalsForProduction(operation, exportRows), [operation, exportRows])

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-bold">{title}</h1>
          <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">{description}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => downloadProductionReportExcel(exportFileStem, columns, exportRows, totals)}
            disabled={loading || Boolean(error) || exportRows.length === 0}
          >
            <Download className="h-4 w-4 mr-2" />
            {selectedRows.length > 0 ? `Download (${selectedRows.length})` : "Download"}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className="h-4 w-4 mr-2" />
            Refresh
          </Button>
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">Loading report…</p>
      ) : error ? (
        <p className="text-sm text-red-500">{error}</p>
      ) : (
        <>
          <DataTable
            key={`${operation}-${tableKey}`}
            columns={columns}
            data={rows}
            getRowId={(row) => String(row.id)}
            onSelectedRowsChange={handleSelectedRowsChange}
            scrollable
            scrollHeight="calc(100dvh - 12rem)"
            size="xs"
          />
          {rows.length > 0 && <ReportTotalsBar items={totals} />}
        </>
      )}
    </div>
  )
}
