import { useEffect, useMemo, useState } from "react"
import type { ColumnDef } from "@tanstack/react-table"
import { RefreshCw } from "lucide-react"

import { ColumnHeader } from "@/components/column-header"
import { DataTable } from "@/components/data-table"
import { Button } from "@/components/ui/button"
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

  const load = () => {
    setLoading(true)
    setError(null)
    getEveryRollsStock(false, "finished_goods")
      .then((rows) => setRolls(rows.filter((row) => !row.consumed)))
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

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Rolls produced by slitting, waiting here until dispatch.
        </p>
        <Button type="button" variant="outline" size="sm" onClick={load} disabled={loading}>
          <RefreshCw className="h-4 w-4 mr-2" />
          Refresh
        </Button>
      </div>
      {!loading && !error && (
        <div className="rounded-[2px] border border-zinc-600 overflow-hidden max-w-md">
          <table className="w-full text-xs">
            <tbody>
              <tr>
                <td className="py-2 px-3 text-gray-900 dark:text-zinc-300 font-medium bg-sidebar border-r border-zinc-600">
                  Rolls
                </td>
                <td className="py-2 px-3 text-gray-900 dark:text-zinc-300 font-semibold border-r border-zinc-600">
                  {rolls.length}
                </td>
                <td className="py-2 px-3 text-gray-900 dark:text-zinc-300 font-medium bg-sidebar border-r border-zinc-600">
                  Net weight
                </td>
                <td className="py-2 px-3 text-gray-900 dark:text-zinc-300 font-semibold">
                  {totalKg.toFixed(2)} kg
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      {loading ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">Loading rolls…</p>
      ) : error ? (
        <p className="text-sm text-red-500">{error}</p>
      ) : rolls.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">No slit rolls waiting for dispatch.</p>
      ) : (
        <DataTable columns={columns} data={rolls} scrollable scrollHeight="calc(100dvh - 16rem)" size="xs" />
      )}
    </div>
  )
}
