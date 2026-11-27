import { useEffect, useMemo, useState } from "react"
import type { ColumnDef } from "@tanstack/react-table"
import { RefreshCw, X } from "lucide-react"

import { ColumnHeader } from "@/components/column-header"
import { DataTable } from "@/components/data-table"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { dispatchRoll, getDispatchedRollIds } from "@/lib/dispatch-api"
import { getEveryRollsStock } from "@/lib/rolls-stock-api"
import { includesStringFilterFn } from "@/lib/table-filter-utils"

type DispatchRoll = Awaited<ReturnType<typeof getEveryRollsStock>>[number]

function displayValue(value: unknown) {
  if (value == null || value === "") return "-"
  return String(value)
}

function displayKg(value: unknown) {
  if (value == null || value === "") return "-"
  const n = Number(value)
  return Number.isNaN(n) ? "-" : `${n.toFixed(2)} kg`
}

function displayMeter(value: unknown) {
  if (value == null || value === "") return "-"
  const n = Number(value)
  return Number.isNaN(n) || n <= 0 ? "-" : `${Math.round(n)} m`
}

function todayIso() {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, "0")
  const day = String(now.getDate()).padStart(2, "0")
  return `${now.getFullYear()}-${month}-${day}`
}

function apiError(err: unknown, fallback: string) {
  const detail = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail
  return typeof detail === "string" ? detail : fallback
}

const columns: ColumnDef<DispatchRoll>[] = [
  {
    accessorKey: "itemName",
    header: ({ column }) => (
      <ColumnHeader title="Item" column={column} placeholder="Filter item..." />
    ),
    cell: ({ row }) => <div className="text-xs">{displayValue(row.original.itemName)}</div>,
    filterFn: includesStringFilterFn,
  },
  {
    accessorKey: "barcode",
    header: ({ column }) => (
      <ColumnHeader title="Barcode" column={column} placeholder="Filter barcode..." />
    ),
    cell: ({ row }) => <div className="font-mono text-xs">{displayValue(row.original.barcode)}</div>,
    filterFn: includesStringFilterFn,
  },
  {
    accessorKey: "size",
    header: ({ column }) => <ColumnHeader title="Size" column={column} placeholder="Filter size..." />,
    cell: ({ row }) => <div className="text-xs">{displayValue(row.original.size)}</div>,
    filterFn: includesStringFilterFn,
  },
  {
    accessorKey: "micron",
    header: ({ column }) => (
      <ColumnHeader title="Micron" column={column} placeholder="Filter micron..." />
    ),
    cell: ({ row }) => <div className="text-xs">{displayValue(row.original.micron)}</div>,
    filterFn: includesStringFilterFn,
  },
  {
    accessorKey: "netweight",
    header: ({ column }) => (
      <ColumnHeader title="Net weight" column={column} placeholder="Filter weight..." />
    ),
    cell: ({ row }) => <div className="text-xs">{displayKg(row.original.netweight)}</div>,
    filterFn: includesStringFilterFn,
  },
  {
    accessorKey: "meter",
    header: ({ column }) => <ColumnHeader title="Meter" column={column} placeholder="Filter meter..." />,
    cell: ({ row }) => <div className="text-xs">{displayMeter(row.original.meter)}</div>,
    filterFn: includesStringFilterFn,
  },
  {
    accessorKey: "jobCardNumber",
    header: ({ column }) => (
      <ColumnHeader title="Job card" column={column} placeholder="Filter job card..." />
    ),
    cell: ({ row }) => <div className="text-xs">{displayValue(row.original.jobCardNumber)}</div>,
    filterFn: includesStringFilterFn,
  },
  {
    accessorKey: "operatorName",
    header: ({ column }) => (
      <ColumnHeader title="Operator" column={column} placeholder="Filter operator..." />
    ),
    cell: ({ row }) => <div className="text-xs">{displayValue(row.original.operatorName)}</div>,
    filterFn: includesStringFilterFn,
  },
  {
    accessorKey: "shift",
    header: ({ column }) => <ColumnHeader title="Shift" column={column} placeholder="Filter shift..." />,
    cell: ({ row }) => <div className="text-xs">{displayValue(row.original.shift)}</div>,
    filterFn: includesStringFilterFn,
  },
]

export function DispatchPanel() {
  const [rolls, setRolls] = useState<DispatchRoll[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [selected, setSelected] = useState<DispatchRoll | null>(null)
  const [dispatchDate, setDispatchDate] = useState(todayIso())
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const load = () => {
    setLoading(true)
    setError(null)
    Promise.all([
      getEveryRollsStock(false, "finished_goods"),
      getDispatchedRollIds().catch(() => [] as number[]),
    ])
      .then(([rows, dispatchedIds]) => {
        const dispatched = new Set(dispatchedIds)
        setRolls(rows.filter((row) => !row.consumed && !dispatched.has(row.id)))
      })
      .catch(() => {
        setRolls([])
        setError("Failed to load produced rolls.")
      })
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    load()
  }, [])

  const totalKg = useMemo(
    () => rolls.reduce((sum, roll) => sum + (Number(roll.netweight) || 0), 0),
    [rolls]
  )

  const openRoll = (roll: DispatchRoll) => {
    setSelected(roll)
    setDispatchDate(todayIso())
    setSaveError(null)
    setNotice(null)
  }

  const closeRoll = () => {
    if (saving) return
    setSelected(null)
    setSaveError(null)
  }

  const submitDispatch = () => {
    if (!selected) return
    setSaving(true)
    setSaveError(null)
    dispatchRoll(selected.id, dispatchDate || todayIso())
      .then((saved) => {
        setRolls((current) => current.filter((row) => row.id !== selected.id))
        setSelected(null)
        const customer = saved.partyName ? ` · ${saved.partyName}` : ""
        setNotice(`Dispatched ${saved.dispatchNumber}${customer}`)
      })
      .catch((err) => {
        setSaveError(apiError(err, "Failed to dispatch this roll."))
      })
      .finally(() => setSaving(false))
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-100">Produced rolls</h2>
          {!loading && !error && (
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              {rolls.length} rolls · {totalKg.toFixed(2)} kg · click a roll to dispatch
            </p>
          )}
        </div>
        <Button type="button" variant="outline" size="sm" onClick={load} disabled={loading}>
          <RefreshCw className="h-4 w-4 mr-2" />
          Refresh
        </Button>
      </div>
      {notice && <p className="text-sm text-green-700 dark:text-green-400">{notice}</p>}
      {loading ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">Loading rolls…</p>
      ) : error ? (
        <p className="text-sm text-red-500">{error}</p>
      ) : rolls.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">No produced rolls.</p>
      ) : (
        <DataTable
          columns={columns}
          data={rolls}
          scrollable
          scrollHeight="calc(100dvh - 14rem)"
          size="xs"
          showSelectionSummary={false}
          onRowClick={openRoll}
        />
      )}

      {selected && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <Card className="w-full max-w-lg">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle>Dispatch roll</CardTitle>
              <Button type="button" variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={closeRoll}>
                <X className="h-4 w-4" />
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="col-span-2">
                  <p className="text-muted-foreground">Item</p>
                  <p className="font-medium">{displayValue(selected.itemName)}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Barcode</p>
                  <p className="font-medium font-mono">{displayValue(selected.barcode)}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Net weight</p>
                  <p className="font-medium">{displayKg(selected.netweight)}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Size</p>
                  <p className="font-medium">{displayValue(selected.size)}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Micron</p>
                  <p className="font-medium">{displayValue(selected.micron)}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Meter</p>
                  <p className="font-medium">{displayMeter(selected.meter)}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Operator</p>
                  <p className="font-medium">{displayValue(selected.operatorName)}</p>
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="dispatchDate">Dispatch date</Label>
                <Input
                  id="dispatchDate"
                  type="date"
                  value={dispatchDate}
                  onChange={(event) => setDispatchDate(event.target.value)}
                />
              </div>
              {saveError && <p className="text-sm text-red-500">{saveError}</p>}
            </CardContent>
            <CardFooter className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={closeRoll} disabled={saving}>
                Cancel
              </Button>
              <Button type="button" onClick={submitDispatch} disabled={saving}>
                {saving ? "Saving…" : "Dispatch"}
              </Button>
            </CardFooter>
          </Card>
        </div>
      )}
    </div>
  )
}
