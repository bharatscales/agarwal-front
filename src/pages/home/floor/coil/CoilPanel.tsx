import { useCallback, useEffect, useMemo, useState } from "react"
import { Download, Plus, RefreshCw, Trash2 } from "lucide-react"
import * as XLSX from "xlsx"

import {
  ReportTotalsBar,
  appendExcelTotalRow,
  appendExcelTotals,
  formatKg,
  formatQty,
  sumNumber,
} from "@/components/report-totals-bar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  createCoilRewindingLog,
  deleteCoilRewindingLog,
  listCoilRewindingLogs,
  updateCoilRewindingLog,
  type CoilRewindingLog,
} from "@/lib/coil-rewinding-api"
import { useAuth } from "@/contexts/AuthContext"

type DraftRow = {
  key: string
  id?: number
  batchNo: string
  itemName: string
  noOfRoll: string
  rewindType: string
  totalWastageKg: string
  slittingDate: string
  slittingShaft: string
  slittingOperatorName: string
  reasonOfWastage: string
  verifiedBy: string
  saving?: boolean
}

function todayIso() {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, "0")
  const day = String(now.getDate()).padStart(2, "0")
  return `${now.getFullYear()}-${month}-${day}`
}

function emptyDraft(key = `new-${Date.now()}`): DraftRow {
  return {
    key,
    batchNo: "",
    itemName: "",
    noOfRoll: "",
    rewindType: "",
    totalWastageKg: "",
    slittingDate: "",
    slittingShaft: "",
    slittingOperatorName: "",
    reasonOfWastage: "",
    verifiedBy: "",
  }
}

function fromApi(row: CoilRewindingLog): DraftRow {
  return {
    key: `id-${row.id}`,
    id: row.id,
    batchNo: row.batchNo ?? "",
    itemName: row.itemName ?? "",
    noOfRoll: row.noOfRoll != null ? String(row.noOfRoll) : "",
    rewindType: row.rewindType ?? "",
    totalWastageKg: row.totalWastageKg != null ? String(row.totalWastageKg) : "",
    slittingDate: row.slittingDate ?? "",
    slittingShaft: row.slittingShaft ?? "",
    slittingOperatorName: row.slittingOperatorName ?? "",
    reasonOfWastage: row.reasonOfWastage ?? "",
    verifiedBy: row.verifiedBy ?? "",
  }
}

function parseOptionalNumber(value: string) {
  const trimmed = value.trim()
  if (!trimmed) return null
  const n = Number(trimmed)
  return Number.isFinite(n) ? n : null
}

function apiError(err: unknown, fallback: string) {
  const detail = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail
  return typeof detail === "string" ? detail : fallback
}

const COLUMNS = [
  "Batch No.",
  "Item",
  "No. of Roll",
  "Single / Double Rewind",
  "Total Wastage (Kg)",
  "Slitting Date",
  "Slitting Shaft",
  "Slitting Operator Name",
  "Reason of Wastage",
  "Verified By",
] as const

export function CoilPanel() {
  const { user } = useAuth()
  const [logDate, setLogDate] = useState(todayIso)
  const [operatorName, setOperatorName] = useState(user?.username?.trim() || "")
  const [shift, setShift] = useState("A")
  const [rows, setRows] = useState<DraftRow[]>([emptyDraft("draft-1")])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await listCoilRewindingLogs(logDate)
      if (data.length === 0) {
        setRows([emptyDraft("draft-1")])
      } else {
        const mapped = data.map(fromApi)
        const header = data[0]
        if (header.operatorName) setOperatorName(header.operatorName)
        if (header.shift) setShift(header.shift)
        setRows([...mapped, emptyDraft(`draft-${Date.now()}`)])
      }
    } catch (err) {
      setError(apiError(err, "Failed to load coil rewinding log."))
      setRows([emptyDraft("draft-1")])
    } finally {
      setLoading(false)
    }
  }, [logDate])

  useEffect(() => {
    void load()
  }, [load])

  const updateRow = (key: string, patch: Partial<DraftRow>) => {
    setRows((prev) => prev.map((row) => (row.key === key ? { ...row, ...patch } : row)))
  }

  const savedRows = useMemo(() => rows.filter((row) => row.id != null), [rows])

  const totals = useMemo(() => {
    const noOfRoll = sumNumber(savedRows, (r) => parseOptionalNumber(r.noOfRoll))
    const wastage = sumNumber(savedRows, (r) => parseOptionalNumber(r.totalWastageKg))
    return [
      { label: "Total Entries", value: String(savedRows.length) },
      { label: "Total No. of Roll", value: formatQty(noOfRoll, 0) },
      { label: "Total Wastage", value: formatKg(wastage) },
    ]
  }, [savedRows])

  const saveRow = async (row: DraftRow) => {
    if (!row.batchNo.trim() && !row.itemName.trim()) {
      setError("Enter Batch No. or Item before saving.")
      return
    }
    setNotice(null)
    setError(null)
    updateRow(row.key, { saving: true })
    const payload = {
      logDate,
      shift: shift.trim() || null,
      operatorName: operatorName.trim() || null,
      batchNo: row.batchNo.trim() || null,
      itemName: row.itemName.trim() || null,
      noOfRoll: parseOptionalNumber(row.noOfRoll),
      rewindType: row.rewindType.trim() || null,
      totalWastageKg: parseOptionalNumber(row.totalWastageKg),
      slittingDate: row.slittingDate || null,
      slittingShaft: row.slittingShaft.trim() || null,
      slittingOperatorName: row.slittingOperatorName.trim() || null,
      reasonOfWastage: row.reasonOfWastage.trim() || null,
      verifiedBy: row.verifiedBy.trim() || null,
    }
    try {
      if (row.id != null) {
        const updated = await updateCoilRewindingLog(row.id, payload)
        setRows((prev) =>
          prev.map((r) => (r.key === row.key ? { ...fromApi(updated), saving: false } : r))
        )
        setNotice("Entry updated.")
      } else {
        const created = await createCoilRewindingLog(payload)
        setRows((prev) => {
          const without = prev.filter((r) => r.key !== row.key)
          return [...without.filter((r) => r.id != null), fromApi(created), emptyDraft(`draft-${Date.now()}`)]
        })
        setNotice("Entry saved.")
      }
    } catch (err) {
      setError(apiError(err, "Failed to save entry."))
      updateRow(row.key, { saving: false })
    }
  }

  const removeRow = async (row: DraftRow) => {
    if (row.id == null) {
      setRows((prev) => {
        const next = prev.filter((r) => r.key !== row.key)
        return next.length ? next : [emptyDraft("draft-1")]
      })
      return
    }
    setError(null)
    try {
      await deleteCoilRewindingLog(row.id)
      setRows((prev) => {
        const next = prev.filter((r) => r.key !== row.key)
        return next.some((r) => r.id == null) ? next : [...next, emptyDraft(`draft-${Date.now()}`)]
      })
      setNotice("Entry deleted.")
    } catch (err) {
      setError(apiError(err, "Failed to delete entry."))
    }
  }

  const downloadExcel = () => {
    const headers = [...COLUMNS]
    const aoa: (string | number)[][] = [
      ["AGARWAL FLEXIBLE PACKAGING, SITARGANJ"],
      ["PROCESS CONTROL (LOG) SHEET - COIL REWINDING"],
      [`Operator Name: ${operatorName || "-"}`, `Date: ${logDate}`, `Shift: ${shift || "-"}`],
      [],
      headers,
      ...savedRows.map((row) => [
        row.batchNo,
        row.itemName,
        parseOptionalNumber(row.noOfRoll) ?? "",
        row.rewindType,
        parseOptionalNumber(row.totalWastageKg) ?? "",
        row.slittingDate,
        row.slittingShaft,
        row.slittingOperatorName,
        row.reasonOfWastage,
        row.verifiedBy,
      ]),
    ]
    appendExcelTotalRow(aoa, headers, {
      "No. of Roll": Number(sumNumber(savedRows, (r) => parseOptionalNumber(r.noOfRoll)).toFixed(0)),
      "Total Wastage (Kg)": Number(
        sumNumber(savedRows, (r) => parseOptionalNumber(r.totalWastageKg)).toFixed(2)
      ),
    })
    appendExcelTotals(aoa, totals, 0, 1)
    const worksheet = XLSX.utils.aoa_to_sheet(aoa)
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, worksheet, "Coil Rewinding")
    XLSX.writeFile(workbook, `Coil-Rewinding-${logDate}.xlsx`)
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border-2 border-primary/30 bg-secondary/40 p-4 space-y-3">
        <div className="text-center space-y-1">
          <h2 className="text-base sm:text-lg font-bold tracking-wide text-secondary-foreground">
            AGARWAL FLEXIBLE PACKAGING, SITARGANJ
          </h2>
          <p className="text-sm sm:text-base font-semibold text-primary">
            PROCESS CONTROL (LOG) SHEET - COIL REWINDING
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-1">
            <Label htmlFor="coil-operator">Operator Name</Label>
            <Input
              id="coil-operator"
              value={operatorName}
              onChange={(e) => setOperatorName(e.target.value)}
              placeholder="Operator name"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="coil-date">Date</Label>
            <Input
              id="coil-date"
              type="date"
              value={logDate}
              onChange={(e) => setLogDate(e.target.value || todayIso())}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="coil-shift">Shift</Label>
            <select
              id="coil-shift"
              value={shift}
              onChange={(e) => setShift(e.target.value)}
              className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
            >
              <option value="A">A</option>
              <option value="B">B</option>
              <option value="C">C</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 justify-end">
          <Button type="button" variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className="h-4 w-4 mr-2" />
            Refresh
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={downloadExcel}
            disabled={savedRows.length === 0}
          >
            <Download className="h-4 w-4 mr-2" />
            Download
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setRows((prev) => [...prev, emptyDraft(`draft-${Date.now()}`)])}
          >
            <Plus className="h-4 w-4 mr-2" />
            Add row
          </Button>
        </div>
      </div>

      {notice && <p className="text-sm text-green-700 dark:text-green-400">{notice}</p>}
      {error && <p className="text-sm text-red-500">{error}</p>}
      {loading ? (
        <p className="text-sm text-muted-foreground">Loading coil rewinding log…</p>
      ) : (
        <>
          <div className="overflow-auto rounded-lg border border-border bg-background">
            <table className="min-w-[1100px] w-full border-collapse text-xs">
              <thead>
                <tr className="bg-secondary/70">
                  {COLUMNS.map((title) => (
                    <th
                      key={title}
                      className="border border-border px-2 py-2 text-left font-semibold whitespace-nowrap"
                    >
                      {title}
                    </th>
                  ))}
                  <th className="border border-border px-2 py-2 text-left font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.key} className="align-top">
                    <td className="border border-border p-1">
                      <Input
                        value={row.batchNo}
                        onChange={(e) => updateRow(row.key, { batchNo: e.target.value })}
                        className="h-8 text-xs"
                      />
                    </td>
                    <td className="border border-border p-1">
                      <Input
                        value={row.itemName}
                        onChange={(e) => updateRow(row.key, { itemName: e.target.value })}
                        className="h-8 text-xs"
                      />
                    </td>
                    <td className="border border-border p-1">
                      <Input
                        type="number"
                        value={row.noOfRoll}
                        onChange={(e) => updateRow(row.key, { noOfRoll: e.target.value })}
                        className="h-8 text-xs"
                      />
                    </td>
                    <td className="border border-border p-1">
                      <select
                        value={row.rewindType}
                        onChange={(e) => updateRow(row.key, { rewindType: e.target.value })}
                        className="flex h-8 w-full rounded-md border border-input bg-transparent px-2 text-xs"
                      >
                        <option value="">-</option>
                        <option value="Single">Single</option>
                        <option value="Double">Double</option>
                      </select>
                    </td>
                    <td className="border border-border p-1">
                      <Input
                        type="number"
                        step="0.01"
                        value={row.totalWastageKg}
                        onChange={(e) => updateRow(row.key, { totalWastageKg: e.target.value })}
                        className="h-8 text-xs"
                      />
                    </td>
                    <td className="border border-border p-1">
                      <Input
                        type="date"
                        value={row.slittingDate}
                        onChange={(e) => updateRow(row.key, { slittingDate: e.target.value })}
                        className="h-8 text-xs"
                      />
                    </td>
                    <td className="border border-border p-1">
                      <Input
                        value={row.slittingShaft}
                        onChange={(e) => updateRow(row.key, { slittingShaft: e.target.value })}
                        className="h-8 text-xs"
                      />
                    </td>
                    <td className="border border-border p-1">
                      <Input
                        value={row.slittingOperatorName}
                        onChange={(e) => updateRow(row.key, { slittingOperatorName: e.target.value })}
                        className="h-8 text-xs"
                      />
                    </td>
                    <td className="border border-border p-1">
                      <Input
                        value={row.reasonOfWastage}
                        onChange={(e) => updateRow(row.key, { reasonOfWastage: e.target.value })}
                        className="h-8 text-xs"
                      />
                    </td>
                    <td className="border border-border p-1">
                      <Input
                        value={row.verifiedBy}
                        onChange={(e) => updateRow(row.key, { verifiedBy: e.target.value })}
                        className="h-8 text-xs"
                      />
                    </td>
                    <td className="border border-border p-1">
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-8 px-2"
                          disabled={row.saving}
                          onClick={() => void saveRow(row)}
                        >
                          {row.saving ? "…" : row.id != null ? "Update" : "Save"}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-8 px-2 text-red-600"
                          onClick={() => void removeRow(row)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
                {savedRows.length > 0 && (
                  <tr className="bg-secondary/50 font-semibold">
                    <td className="border border-border px-2 py-2">TOTAL</td>
                    <td className="border border-border px-2 py-2" />
                    <td className="border border-border px-2 py-2">
                      {formatQty(sumNumber(savedRows, (r) => parseOptionalNumber(r.noOfRoll)), 0)}
                    </td>
                    <td className="border border-border px-2 py-2" />
                    <td className="border border-border px-2 py-2">
                      {formatQty(sumNumber(savedRows, (r) => parseOptionalNumber(r.totalWastageKg)))}
                    </td>
                    <td className="border border-border px-2 py-2" colSpan={6} />
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {savedRows.length > 0 && <ReportTotalsBar items={totals} />}
        </>
      )}
    </div>
  )
}
