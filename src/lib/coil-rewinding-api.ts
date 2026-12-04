import api from "./axios"

export type CoilRewindingLog = {
  id: number
  logDate: string
  shift: string | null
  operatorName: string | null
  batchNo: string | null
  itemName: string | null
  noOfRoll: number | null
  rewindType: string | null
  totalWastageKg: number | null
  slittingDate: string | null
  slittingShaft: string | null
  slittingOperatorName: string | null
  reasonOfWastage: string | null
  verifiedBy: string | null
  createdAt: string | null
}

export type CoilRewindingPayload = {
  logDate: string
  shift?: string | null
  operatorName?: string | null
  batchNo?: string | null
  itemName?: string | null
  noOfRoll?: number | null
  rewindType?: string | null
  totalWastageKg?: number | null
  slittingDate?: string | null
  slittingShaft?: string | null
  slittingOperatorName?: string | null
  reasonOfWastage?: string | null
  verifiedBy?: string | null
}

type CoilRewindingResponse = {
  id: number
  log_date: string
  shift?: string | null
  operator_name?: string | null
  batch_no?: string | null
  item_name?: string | null
  no_of_roll?: number | null
  rewind_type?: string | null
  total_wastage_kg?: number | null
  slitting_date?: string | null
  slitting_shaft?: string | null
  slitting_operator_name?: string | null
  reason_of_wastage?: string | null
  verified_by?: string | null
  created_at?: string | null
}

const mapRow = (row: CoilRewindingResponse): CoilRewindingLog => ({
  id: row.id,
  logDate: row.log_date,
  shift: row.shift ?? null,
  operatorName: row.operator_name ?? null,
  batchNo: row.batch_no ?? null,
  itemName: row.item_name ?? null,
  noOfRoll: row.no_of_roll ?? null,
  rewindType: row.rewind_type ?? null,
  totalWastageKg: row.total_wastage_kg ?? null,
  slittingDate: row.slitting_date ?? null,
  slittingShaft: row.slitting_shaft ?? null,
  slittingOperatorName: row.slitting_operator_name ?? null,
  reasonOfWastage: row.reason_of_wastage ?? null,
  verifiedBy: row.verified_by ?? null,
  createdAt: row.created_at ?? null,
})

const toBody = (payload: CoilRewindingPayload) => ({
  log_date: payload.logDate,
  shift: payload.shift ?? null,
  operator_name: payload.operatorName ?? null,
  batch_no: payload.batchNo ?? null,
  item_name: payload.itemName ?? null,
  no_of_roll: payload.noOfRoll ?? null,
  rewind_type: payload.rewindType ?? null,
  total_wastage_kg: payload.totalWastageKg ?? null,
  slitting_date: payload.slittingDate || null,
  slitting_shaft: payload.slittingShaft ?? null,
  slitting_operator_name: payload.slittingOperatorName ?? null,
  reason_of_wastage: payload.reasonOfWastage ?? null,
  verified_by: payload.verifiedBy ?? null,
})

export const listCoilRewindingLogs = async (logDate?: string) => {
  const response = await api.get<CoilRewindingResponse[]>("/coil-rewinding", {
    params: logDate ? { log_date: logDate } : undefined,
  })
  return response.data.map(mapRow)
}

export const createCoilRewindingLog = async (payload: CoilRewindingPayload) => {
  const response = await api.post<CoilRewindingResponse>("/coil-rewinding", toBody(payload))
  return mapRow(response.data)
}

export const updateCoilRewindingLog = async (id: number, payload: Partial<CoilRewindingPayload>) => {
  const body: Record<string, unknown> = {}
  if (payload.logDate !== undefined) body.log_date = payload.logDate
  if (payload.shift !== undefined) body.shift = payload.shift
  if (payload.operatorName !== undefined) body.operator_name = payload.operatorName
  if (payload.batchNo !== undefined) body.batch_no = payload.batchNo
  if (payload.itemName !== undefined) body.item_name = payload.itemName
  if (payload.noOfRoll !== undefined) body.no_of_roll = payload.noOfRoll
  if (payload.rewindType !== undefined) body.rewind_type = payload.rewindType
  if (payload.totalWastageKg !== undefined) body.total_wastage_kg = payload.totalWastageKg
  if (payload.slittingDate !== undefined) body.slitting_date = payload.slittingDate || null
  if (payload.slittingShaft !== undefined) body.slitting_shaft = payload.slittingShaft
  if (payload.slittingOperatorName !== undefined) body.slitting_operator_name = payload.slittingOperatorName
  if (payload.reasonOfWastage !== undefined) body.reason_of_wastage = payload.reasonOfWastage
  if (payload.verifiedBy !== undefined) body.verified_by = payload.verifiedBy
  const response = await api.patch<CoilRewindingResponse>(`/coil-rewinding/${id}`, body)
  return mapRow(response.data)
}

export const deleteCoilRewindingLog = async (id: number) => {
  await api.delete(`/coil-rewinding/${id}`)
}
