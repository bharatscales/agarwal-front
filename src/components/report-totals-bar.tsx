export type ReportTotalItem = {
  label: string
  value: string
}

export function ReportTotalsBar({ items }: { items: ReportTotalItem[] }) {
  if (items.length === 0) return null
  return (
    <div className="mt-4 flex items-center justify-end gap-6 px-4 py-3 bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-800 rounded-lg flex-wrap">
      {items.map((item) => (
        <div key={item.label} className="text-sm">
          <span className="text-gray-600 dark:text-gray-400 font-medium">{item.label}:</span>
          <span className="ml-2 text-gray-900 dark:text-gray-100 font-semibold">{item.value}</span>
        </div>
      ))}
    </div>
  )
}

export function sumNumber(rows: Array<Record<string, unknown> | object>, pick: (row: any) => unknown) {
  return rows.reduce((sum, row) => {
    const n = Number(pick(row))
    return sum + (Number.isFinite(n) ? n : 0)
  }, 0)
}

export function formatKg(value: number, digits = 2) {
  return `${value.toFixed(digits)} kg`
}

export function formatQty(value: number, digits = 2) {
  return value.toFixed(digits)
}

export function formatMeter(value: number) {
  return String(Math.round(value))
}

/** Append a TOTAL row with values aligned under matching header columns. */
export function appendExcelTotalRow(
  aoa: (string | number)[][],
  headers: string[],
  valuesByHeader: Record<string, string | number | null | undefined>,
  label = "TOTAL"
) {
  const row: (string | number)[] = headers.map((header, index) => {
    if (index === 0) return label
    const value = valuesByHeader[header]
    if (value == null || value === "") return ""
    return value
  })
  aoa.push(row)
}

/** Append blank + labeled total rows (label in col A, value in col B). */
export function appendExcelTotals(
  aoa: (string | number)[][],
  items: ReportTotalItem[],
  labelCol = 0,
  valueCol = 1
) {
  if (items.length === 0) return
  aoa.push([])
  for (const item of items) {
    const row: (string | number)[] = []
    row[labelCol] = item.label
    row[valueCol] = item.value
    aoa.push(row)
  }
}
