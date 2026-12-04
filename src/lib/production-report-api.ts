import api from "./axios"

export type ProductionReportOperation =
  | "Printing"
  | "Inspection"
  | "ECL"
  | "Lamination"
  | "Slitting"

export type ProductionReportRow = {
  id: number
  producedAt: string | null
  startedAt: string | null
  finishedAt: string | null
  machineName: string | null
  operatorName: string | null
  shift: string | null
  woNumber: string | null
  jobCardNumber: string | null
  itemName: string | null
  partyName: string | null
  barcode: string | null
  size: number | null
  micron: number | null
  gsm: number | null
  mcSpeed: number | null
  noOfCuts: number | null
  netweight: number | null
  meter: number | null
  parentNetweight: number | null
  parentMeter: number | null
  wipInputWeight: number | null
  rmInputWeight: number | null
  plainWastage: number | null
  printedWastage: number | null
  wastage: number | null
  wastageReason: string | null
  remark: string | null
  inkGsm: number | null
  inkGsmByInkWt: number | null
  trimWastage: number | null
  lumpsWastage: number | null
  eclOutputWastage: number | null
  eclWastage: number | null
  laminationWastage: number | null
  slitterWastage: number | null
  adhesiveOh: number | null
  adhesiveNco: number | null
  ohPercent: number | null
  balanceWeight: number | null
  structure: string | null
  ply: string | null
  coatingGsm: number | null
}

type ProductionReportResponse = {
  id: number
  produced_at?: string | null
  started_at?: string | null
  finished_at?: string | null
  machine_name?: string | null
  operator_name?: string | null
  shift?: string | null
  wo_number?: string | null
  job_card_number?: string | null
  item_name?: string | null
  party_name?: string | null
  barcode?: string | null
  size?: number | null
  micron?: number | null
  gsm?: number | null
  mc_speed?: number | null
  no_of_cuts?: number | null
  netweight?: number | null
  meter?: number | null
  parent_netweight?: number | null
  parent_meter?: number | null
  wip_input_weight?: number | null
  rm_input_weight?: number | null
  plain_wastage?: number | null
  printed_wastage?: number | null
  wastage?: number | null
  wastage_reason?: string | null
  remark?: string | null
  ink_gsm?: number | null
  ink_gsm_by_ink_wt?: number | null
  trim_wastage?: number | null
  lumps_wastage?: number | null
  ecl_output_wastage?: number | null
  ecl_wastage?: number | null
  lamination_wastage?: number | null
  slitter_wastage?: number | null
  adhesive_oh?: number | null
  adhesive_nco?: number | null
  oh_percent?: number | null
  balance_weight?: number | null
  structure?: string | null
  ply?: string | null
  coating_gsm?: number | null
}

const mapRow = (row: ProductionReportResponse): ProductionReportRow => ({
  id: row.id,
  producedAt: row.produced_at ?? null,
  startedAt: row.started_at ?? null,
  finishedAt: row.finished_at ?? null,
  machineName: row.machine_name ?? null,
  operatorName: row.operator_name ?? null,
  shift: row.shift ?? null,
  woNumber: row.wo_number ?? null,
  jobCardNumber: row.job_card_number ?? null,
  itemName: row.item_name ?? null,
  partyName: row.party_name ?? null,
  barcode: row.barcode ?? null,
  size: row.size ?? null,
  micron: row.micron ?? null,
  gsm: row.gsm ?? null,
  mcSpeed: row.mc_speed ?? null,
  noOfCuts: row.no_of_cuts ?? null,
  netweight: row.netweight ?? null,
  meter: row.meter ?? null,
  parentNetweight: row.parent_netweight ?? null,
  parentMeter: row.parent_meter ?? null,
  wipInputWeight: row.wip_input_weight ?? null,
  rmInputWeight: row.rm_input_weight ?? null,
  plainWastage: row.plain_wastage ?? null,
  printedWastage: row.printed_wastage ?? null,
  wastage: row.wastage ?? null,
  wastageReason: row.wastage_reason ?? null,
  remark: row.remark ?? null,
  inkGsm: row.ink_gsm ?? null,
  inkGsmByInkWt: row.ink_gsm_by_ink_wt ?? null,
  trimWastage: row.trim_wastage ?? null,
  lumpsWastage: row.lumps_wastage ?? null,
  eclOutputWastage: row.ecl_output_wastage ?? null,
  eclWastage: row.ecl_wastage ?? null,
  laminationWastage: row.lamination_wastage ?? null,
  slitterWastage: row.slitter_wastage ?? null,
  adhesiveOh: row.adhesive_oh ?? null,
  adhesiveNco: row.adhesive_nco ?? null,
  ohPercent: row.oh_percent ?? null,
  balanceWeight: row.balance_weight ?? null,
  structure: row.structure ?? null,
  ply: row.ply ?? null,
  coatingGsm: row.coating_gsm ?? null,
})

export const getProductionReport = async (operation: ProductionReportOperation) => {
  const response = await api.get<ProductionReportResponse[]>("/rolls-stock/production-report", {
    params: { operation },
  })
  return response.data.map(mapRow)
}
