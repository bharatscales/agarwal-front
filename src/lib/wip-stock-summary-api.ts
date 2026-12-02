import api from "./axios"

export type WipStockSummaryRow = {
  woNumber: string | null
  itemName: string | null
  printedSize: number | null
  printedQty: number
  inspectionQty: number
  eclQty: number
  laminatedQty: number
  slittingQty: number
  fgStock: number
}

type WipStockSummaryResponse = {
  wo_number?: string | null
  item_name?: string | null
  printed_size?: number | null
  printed_qty?: number | null
  inspection_qty?: number | null
  ecl_qty?: number | null
  laminated_qty?: number | null
  slitting_qty?: number | null
  fg_stock?: number | null
}

const mapRow = (row: WipStockSummaryResponse): WipStockSummaryRow => ({
  woNumber: row.wo_number ?? null,
  itemName: row.item_name ?? null,
  printedSize: row.printed_size ?? null,
  printedQty: Number(row.printed_qty ?? 0),
  inspectionQty: Number(row.inspection_qty ?? 0),
  eclQty: Number(row.ecl_qty ?? 0),
  laminatedQty: Number(row.laminated_qty ?? 0),
  slittingQty: Number(row.slitting_qty ?? 0),
  fgStock: Number(row.fg_stock ?? 0),
})

export const getWipStockSummary = async () => {
  const response = await api.get<WipStockSummaryResponse[]>("/rolls-stock/wip-stock-summary")
  return response.data.map(mapRow)
}
