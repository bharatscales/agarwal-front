import { useCallback, useEffect, useMemo, useState } from "react"
import type { ColumnDef } from "@tanstack/react-table"
import { Download, RefreshCw } from "lucide-react"
import * as XLSX from "xlsx"

import { ColumnHeader } from "@/components/column-header"
import { DataTable } from "@/components/data-table"
import {
  ReportTotalsBar,
  appendExcelTotalRow,
  appendExcelTotals,
  formatKg,
  sumNumber,
  type ReportTotalItem,
} from "@/components/report-totals-bar"
import { Button } from "@/components/ui/button"
import { includesStringFilterFn } from "@/lib/table-filter-utils"
import { getWipStockSummary, type WipStockSummaryRow } from "@/lib/wip-stock-summary-api"

type DisplayRow = WipStockSummaryRow & { srNo: number }

function formatDateLabel(value = new Date()) {
  const day = String(value.getDate()).padStart(2, "0")
  const month = String(value.getMonth() + 1).padStart(2, "0")
  const year = value.getFullYear()
  return `${day}.${month}.${year}`
}

function displayValue(value: unknown) {
  if (value == null || value === "") return "-"
  return String(value)
}

function displayNumber(value: unknown, digits = 2) {
  if (value == null || value === "") return "-"
  const n = Number(value)
  if (Number.isNaN(n) || n === 0) return "-"
  return n.toFixed(digits)
}

function textCol(
  id: string,
  title: string,
  accessor: (row: DisplayRow) => unknown
): ColumnDef<DisplayRow> {
  return {
    id,
    accessorFn: accessor,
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
  accessor: (row: DisplayRow) => unknown,
  digits = 2
): ColumnDef<DisplayRow> {
  return {
    id,
    accessorFn: accessor,
    header: ({ column }) => (
      <ColumnHeader title={title} column={column} placeholder={`Filter ${title.toLowerCase()}...`} compact />
    ),
    cell: ({ row }) => (
      <div className="text-xs whitespace-nowrap tabular-nums">{displayNumber(accessor(row.original), digits)}</div>
    ),
    filterFn: includesStringFilterFn,
  }
}

function qtyOrBlank(value: number) {
  return value > 0 ? Number(value.toFixed(2)) : ""
}

function wipStockTotals(rows: DisplayRow[]): ReportTotalItem[] {
  return [
    { label: "Total Batches", value: String(rows.length) },
    { label: "Total Printed Qty", value: formatKg(sumNumber(rows, (r) => r.printedQty)) },
    { label: "Total Inspection Qty", value: formatKg(sumNumber(rows, (r) => r.inspectionQty)) },
    { label: "Total ECL Qty", value: formatKg(sumNumber(rows, (r) => r.eclQty)) },
    { label: "Total Laminated Qty", value: formatKg(sumNumber(rows, (r) => r.laminatedQty)) },
    { label: "Total Slitting Qty", value: formatKg(sumNumber(rows, (r) => r.slittingQty)) },
    { label: "Total F G Stock", value: formatKg(sumNumber(rows, (r) => r.fgStock)) },
  ]
}

function downloadWipStockExcel(rows: DisplayRow[], reportDate: string, totals: ReportTotalItem[]) {
  const headers = [
    "SR.NO",
    "BATCH CODE",
    "JOB NAME",
    "PRINTED SIZE",
    "PRINTED QTY",
    "INSPECTION QTY",
    "ECL QTY",
    "LAMINATED QTY",
    "SLITTING QTY",
    "F G STOCK",
  ]
  const aoa: (string | number)[][] = [
    ["WIP STOCK", "", "", "", "", "", "", "", "DATE-", reportDate],
    headers,
    ...rows.map((row) => [
      row.srNo,
      row.woNumber ?? "",
      row.itemName ?? "",
      row.printedSize != null ? Number(row.printedSize) : "",
      qtyOrBlank(row.printedQty),
      qtyOrBlank(row.inspectionQty),
      qtyOrBlank(row.eclQty),
      qtyOrBlank(row.laminatedQty),
      qtyOrBlank(row.slittingQty),
      qtyOrBlank(row.fgStock),
    ]),
  ]
  appendExcelTotalRow(aoa, headers, {
    "PRINTED QTY": Number(sumNumber(rows, (r) => r.printedQty).toFixed(2)),
    "INSPECTION QTY": Number(sumNumber(rows, (r) => r.inspectionQty).toFixed(2)),
    "ECL QTY": Number(sumNumber(rows, (r) => r.eclQty).toFixed(2)),
    "LAMINATED QTY": Number(sumNumber(rows, (r) => r.laminatedQty).toFixed(2)),
    "SLITTING QTY": Number(sumNumber(rows, (r) => r.slittingQty).toFixed(2)),
    "F G STOCK": Number(sumNumber(rows, (r) => r.fgStock).toFixed(2)),
  })
  appendExcelTotals(aoa, totals, 0, 1)

  const worksheet = XLSX.utils.aoa_to_sheet(aoa)
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, worksheet, "WIP STOCK")
  XLSX.writeFile(workbook, `WIP-STOCK-${new Date().toISOString().slice(0, 10)}.xlsx`)
}

export default function WipStockSummary() {
  const [rows, setRows] = useState<DisplayRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tableKey, setTableKey] = useState(0)
  const reportDate = useMemo(() => formatDateLabel(), [])

  const columns = useMemo<ColumnDef<DisplayRow>[]>(
    () => [
      textCol("srNo", "SR.NO", (r) => r.srNo),
      textCol("batchCode", "BATCH CODE", (r) => r.woNumber),
      textCol("jobName", "JOB NAME", (r) => r.itemName),
      numCol("printedSize", "PRINTED SIZE", (r) => r.printedSize, 0),
      numCol("printedQty", "PRINTED QTY", (r) => r.printedQty),
      numCol("inspectionQty", "INSPECTION QTY", (r) => r.inspectionQty),
      numCol("eclQty", "ECL QTY", (r) => r.eclQty),
      numCol("laminatedQty", "LAMINATED QTY", (r) => r.laminatedQty),
      numCol("slittingQty", "SLITTING QTY", (r) => r.slittingQty),
      numCol("fgStock", "F G STOCK", (r) => r.fgStock),
    ],
    []
  )

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await getWipStockSummary()
      setRows(data.map((row, index) => ({ ...row, srNo: index + 1 })))
      setTableKey((key) => key + 1)
    } catch {
      setRows([])
      setError("Failed to load WIP stock summary.")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const totals = useMemo(() => wipStockTotals(rows), [rows])

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-bold">WIP STOCK</h1>
          <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
            Current on-hand WIP and finished goods by batch.
          </p>
          <p className="text-sm font-medium mt-2">DATE- {reportDate}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => downloadWipStockExcel(rows, reportDate, totals)}
            disabled={loading || Boolean(error) || rows.length === 0}
          >
            <Download className="h-4 w-4 mr-2" />
            Download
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
      ) : rows.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">No on-hand WIP stock found.</p>
      ) : (
        <>
          <DataTable
            key={tableKey}
            columns={columns}
            data={rows}
            scrollable
            scrollHeight="calc(100dvh - 12rem)"
            size="xs"
            showSelectionSummary={false}
          />
          <ReportTotalsBar items={totals} />
        </>
      )}
    </div>
  )
}
