import api from "./axios"

export type JobCardPayload = {
  jobCardNumber: string
  workOrderId: number
  operation: string
  machineId: number
  operatorName: string
  shift: string
  inputQty?: number | null
  outputQty?: number | null
  wastageQty?: number | null
  inputRollCount?: number | null
  outputRollCount?: number | null
  startedAt?: string | null
  finishedAt?: string | null
}

type JobCardResponse = {
  id: number
  job_card_number: string
  work_order_id: number
  wo_number?: string | null
  party_name?: string | null
  item_name?: string | null
  operation: string
  machine_id: number
  machine_code?: string | null
  machine_name?: string | null
  operator_name: string
  shift: string
  input_qty?: number | null
  output_qty?: number | null
  wastage_qty?: number | null
  input_roll_count?: number | null
  output_roll_count?: number | null
  started_at?: string | null
  finished_at?: string | null
  created_by?: number
  created_at?: string
}

export const mapJobCard = (jc: JobCardResponse) => ({
  id: jc.id,
  jobCardNumber: jc.job_card_number,
  workOrderId: jc.work_order_id,
  woNumber: jc.wo_number,
  partyName: jc.party_name,
  itemName: jc.item_name,
  operation: jc.operation,
  machineId: jc.machine_id,
  machineCode: jc.machine_code,
  machineName: jc.machine_name,
  operatorName: jc.operator_name ?? "",
  shift: jc.shift ?? "",
  inputQty: jc.input_qty,
  outputQty: jc.output_qty,
  wastageQty: jc.wastage_qty,
  inputRollCount: jc.input_roll_count,
  outputRollCount: jc.output_roll_count,
  startedAt: jc.started_at,
  finishedAt: jc.finished_at,
  createdBy: jc.created_by,
  createdAt: jc.created_at,
})

export const getAllJobCards = async (
  skip = 0,
  limit = 100,
  workOrderId?: number,
  operation?: string
) => {
  const params = new URLSearchParams({
    skip: skip.toString(),
    limit: limit.toString(),
  })
  if (workOrderId) {
    params.append("work_order_id", workOrderId.toString())
  }
  if (operation) {
    params.append("operation", operation)
  }
  const response = await api.get<JobCardResponse[]>(`/job-card/?${params.toString()}`)
  return response.data.map(mapJobCard)
}

export const getJobCard = async (jobCardId: number) => {
  const response = await api.get<JobCardResponse>(`/job-card/${jobCardId}`)
  return mapJobCard(response.data)
}

export const createJobCard = async (payload: JobCardPayload) => {
  const response = await api.post<JobCardResponse>("/job-card/", {
    job_card_number: payload.jobCardNumber,
    work_order_id: payload.workOrderId,
    operation: payload.operation,
    machine_id: payload.machineId,
    operator_name: payload.operatorName,
    shift: payload.shift,
    input_qty: payload.inputQty || null,
    output_qty: payload.outputQty || null,
    wastage_qty: payload.wastageQty || null,
    input_roll_count: payload.inputRollCount || null,
    output_roll_count: payload.outputRollCount || null,
    started_at: payload.startedAt || null,
    finished_at: payload.finishedAt || null,
  })
  return mapJobCard(response.data)
}

export const updateJobCard = async (jobCardId: number, payload: Partial<JobCardPayload>) => {
  const updatePayload: any = {}
  if (payload.jobCardNumber !== undefined) updatePayload.job_card_number = payload.jobCardNumber
  if (payload.workOrderId !== undefined) updatePayload.work_order_id = payload.workOrderId
  if (payload.operation !== undefined) updatePayload.operation = payload.operation
  if (payload.machineId !== undefined) updatePayload.machine_id = payload.machineId
  if (payload.operatorName !== undefined) updatePayload.operator_name = payload.operatorName
  if (payload.shift !== undefined) updatePayload.shift = payload.shift
  if (payload.inputQty !== undefined) updatePayload.input_qty = payload.inputQty || null
  if (payload.outputQty !== undefined) updatePayload.output_qty = payload.outputQty || null
  if (payload.wastageQty !== undefined) updatePayload.wastage_qty = payload.wastageQty || null
  if (payload.inputRollCount !== undefined) updatePayload.input_roll_count = payload.inputRollCount || null
  if (payload.outputRollCount !== undefined) updatePayload.output_roll_count = payload.outputRollCount || null
  if (payload.startedAt !== undefined) updatePayload.started_at = payload.startedAt || null
  if (payload.finishedAt !== undefined) updatePayload.finished_at = payload.finishedAt || null

  const response = await api.patch<JobCardResponse>(`/job-card/${jobCardId}`, updatePayload)
  return mapJobCard(response.data)
}

export const deleteJobCard = async (jobCardId: number) => {
  await api.delete(`/job-card/${jobCardId}`)
}

export type ScanRollResponse = {
  job_card: JobCardResponse
  work_order: { id: number; status: string; started_at: string | null }
  roll: {
    id: number
    barcode: string
    size?: number
    micron?: number
    netweight?: number
    issued: boolean
    issued_at: string | null
    // support both possible API keys for item name
    item_name?: string
    itemName?: string
  }
}

export const scanRoll = async (jobCardId: number, barcode: string): Promise<ScanRollResponse> => {
  const response = await api.post<ScanRollResponse>(`/job-card/${jobCardId}/scan-roll`, { barcode: barcode.trim() })
  return response.data
}

export type CurrentRoll = {
  id: number
  barcode: string
  size?: number
  micron?: number
  netweight?: number
  issued: boolean
  issued_at: string | null
  // support both possible API keys for item name
  item_name?: string
  itemName?: string
  stage?: string | null
  item_id?: number | null
  balance_weight?: number | null
  balanceWeight?: number | null
  meter?: number | null
  item_density?: number | null
  itemDensity?: number | null
  gsm?: number | null
  operator_name?: string | null
  operatorName?: string | null
  no_of_tag?: number | null
  noOfTag?: number | null
  no_of_cuts?: number | null
  noOfCuts?: number | null
}

type CurrentRollResponse = {
  roll: CurrentRoll | null
}

export const getCurrentRoll = async (jobCardId: number): Promise<CurrentRoll | null> => {
  const response = await api.get<CurrentRollResponse>(`/job-card/${jobCardId}/current-roll`)
  return response.data.roll ? mapCurrentRoll(response.data.roll) : null
}

type LoadedRollsResponse = {
  rolls: CurrentRoll[]
}

/** All rolls currently loaded (IN movements) on a job card — used by ECL dual-parent flow. */
function mapCurrentRoll(roll: CurrentRoll): CurrentRoll {
  return {
    ...roll,
    operatorName: roll.operatorName ?? roll.operator_name ?? null,
    noOfTag: roll.noOfTag ?? roll.no_of_tag ?? null,
    noOfCuts: roll.noOfCuts ?? roll.no_of_cuts ?? null,
    itemDensity: roll.itemDensity ?? roll.item_density ?? null,
    balanceWeight: roll.balanceWeight ?? roll.balance_weight ?? null,
  }
}

export const getLoadedRolls = async (jobCardId: number): Promise<CurrentRoll[]> => {
  const response = await api.get<LoadedRollsResponse>(`/job-card/${jobCardId}/loaded-rolls`)
  return (response.data.rolls ?? []).map(mapCurrentRoll)
}

/** Unload a mistakenly loaded roll. If it already produced children, it is closed as consumed. */
export const unloadRoll = async (jobCardId: number, rollId: number): Promise<void> => {
  await api.post(`/job-card/${jobCardId}/unload-roll`, { roll_id: rollId })
}

export type ClosedWithoutOutputRoll = {
  id: number
  barcode: string
  itemName: string | null
  size: number | null
  micron: number | null
  netweight: number | null
  meter: number | null
  wastage: number | null
  balanceWeight: number | null
  wastageReason: string | null
  stage: string | null
}

type ClosedWithoutOutputRollResponse = {
  id: number
  barcode: string
  item_name?: string | null
  size?: number | null
  micron?: number | null
  netweight?: number | null
  meter?: number | null
  wastage?: number | null
  balance_weight?: number | null
  wastage_reason?: string | null
  stage?: string | null
}

/** Films consumed on this job card with no produced child roll. */
export const getClosedWithoutOutput = async (jobCardId: number): Promise<ClosedWithoutOutputRoll[]> => {
  const response = await api.get<{ rolls: ClosedWithoutOutputRollResponse[] }>(
    `/job-card/${jobCardId}/closed-without-output`
  )
  return (response.data.rolls ?? []).map((roll) => ({
    id: roll.id,
    barcode: roll.barcode,
    itemName: roll.item_name ?? null,
    size: roll.size ?? null,
    micron: roll.micron ?? null,
    netweight: roll.netweight ?? null,
    meter: roll.meter ?? null,
    wastage: roll.wastage ?? null,
    balanceWeight: roll.balance_weight ?? null,
    wastageReason: roll.wastage_reason ?? null,
    stage: roll.stage ?? null,
  }))
}

/** Consume one loaded film without creating an output roll. Balance weight creates a balance roll. */
export const closeRollWithoutOutput = async (
  jobCardId: number,
  payload: {
    rollId: number
    wastage?: number | null
    plainWastage?: number | null
    printedWastage?: number | null
    inkGsm?: number | null
    inkGsmByInkWt?: number | null
    balanceWeight?: number | null
  }
): Promise<void> => {
  const body: Record<string, number> = { roll_id: payload.rollId }
  if (payload.wastage != null) body.wastage = payload.wastage
  if (payload.plainWastage != null) body.plain_wastage = payload.plainWastage
  if (payload.printedWastage != null) body.printed_wastage = payload.printedWastage
  if (payload.inkGsm != null) body.ink_gsm = payload.inkGsm
  if (payload.inkGsmByInkWt != null) body.ink_gsm_by_ink_wt = payload.inkGsmByInkWt
  if (payload.balanceWeight != null) body.balance_weight = payload.balanceWeight
  await api.post(`/job-card/${jobCardId}/close-roll-without-output`, body)
}

/** Undo a film consumed before an output roll. Clears wastage and returns the film to stock. */
export const undoCloseWithoutOutput = async (jobCardId: number, rollId: number): Promise<void> => {
  await api.post(`/job-card/${jobCardId}/undo-close-without-output`, { roll_id: rollId })
}

/** Record roll job movement with direction 'out' (e.g. after creating WIP printed roll). */
export const addRollMovementOut = async (
  jobCardId: number,
  rollId: number,
  weightAtTime?: number
): Promise<void> => {
  await api.post(`/job-card/${jobCardId}/roll-movement-out`, {
    roll_id: rollId,
    weight_at_time: weightAtTime ?? undefined,
  })
}

/** Create a WIP printed roll and its out-movement in one request (roll always has a movement). */
export type AddPrintedRollPayload = {
  itemId: number
  rollno?: string
  size?: number
  micron?: number
  netweight?: number
  meter?: number
  grossweight?: number
  wastage?: number
  wastageReason?: string | null
  noOfTag?: number | null
  noOfCuts?: number | null
  operatorName?: string | null
  shift?: string | null
  remark?: string | null
  plainWastage?: number
  printedWastage?: number
  inkGsm?: number
  inkGsmByInkWt?: number
  adhesiveOh?: number | null
  adhesiveNco?: number | null
  ohPercent?: number | null
  trimWastage?: number | null
  lumpsWastage?: number | null
  eclOutputWastage?: number | null
  eclWastage?: number | null
  laminationWastage?: number | null
  slitterWastage?: number | null
  gsm?: number | null
  ply?: string | null
  coatingGsm?: number | null
  coilRewinding?: number | null
  slitDirection?: string | null
  coreSize?: number | null
  coilDia?: number | null
  jobRepeat?: number | null
  balanceWeight?: number
  semiConsumed?: boolean
  gradeId?: number
  parentRollIds?: number[]
  parentBalanceWeights?: Array<number | null>
  parentWastages?: Array<number | null>
  parentSemiConsumed?: boolean[]
  weightAtTime?: number
}

export type AddPrintedRollResponse = {
  id: number
  barcode: string
  item_id: number
  item_name?: string | null
  size?: number | null
  micron?: number | null
  netweight?: number | null
  meter?: number | null
  grossweight?: number | null
  wastage?: number | null
}

export const addPrintedRoll = async (
  jobCardId: number,
  payload: AddPrintedRollPayload
): Promise<AddPrintedRollResponse> => {
  const response = await api.post<AddPrintedRollResponse>(
    `/job-card/${jobCardId}/add-printed-roll`,
    {
      item_id: payload.itemId,
      rollno: payload.rollno ?? undefined,
      size: payload.size,
      micron: payload.micron,
      netweight: payload.netweight,
      meter: payload.meter,
      grossweight: payload.grossweight,
      wastage: payload.wastage,
      plain_wastage: payload.plainWastage,
      printed_wastage: payload.printedWastage,
      ink_gsm: payload.inkGsm,
      ink_gsm_by_ink_wt: payload.inkGsmByInkWt,
      no_of_tag: payload.noOfTag ?? undefined,
      no_of_cuts: payload.noOfCuts ?? undefined,
      operator_name: payload.operatorName || undefined,
      shift: payload.shift || undefined,
      remark: payload.remark || undefined,
      balance_weight: payload.semiConsumed ? undefined : payload.balanceWeight,
      semi_consumed: payload.semiConsumed === true,
      grade_id: payload.gradeId ?? undefined,
      parent_roll_ids: payload.parentRollIds?.length ? payload.parentRollIds : undefined,
      weight_at_time: payload.weightAtTime ?? undefined,
    }
  )
  return response.data
}

/** Create a WIP inspection roll and its out-movement in one request (roll always has a movement). */
export const addInspectionRoll = async (
  jobCardId: number,
  payload: AddPrintedRollPayload
): Promise<AddPrintedRollResponse> => {
  const response = await api.post<AddPrintedRollResponse>(
    `/job-card/${jobCardId}/add-inspection-roll`,
    {
      item_id: payload.itemId,
      rollno: payload.rollno ?? undefined,
      size: payload.size,
      micron: payload.micron,
      netweight: payload.netweight,
      grossweight: payload.grossweight,
      wastage: payload.wastage,
      wastage_reason: payload.wastageReason || undefined,
      no_of_tag: payload.noOfTag ?? undefined,
      no_of_cuts: payload.noOfCuts ?? undefined,
      operator_name: payload.operatorName || undefined,
      shift: payload.shift || undefined,
      remark: payload.remark || undefined,
      grade_id: payload.gradeId ?? undefined,
      parent_roll_ids: payload.parentRollIds?.length ? payload.parentRollIds : undefined,
      weight_at_time: payload.weightAtTime ?? undefined,
      balance_weight: payload.semiConsumed ? undefined : payload.balanceWeight,
      semi_consumed: payload.semiConsumed === true,
    }
  )
  return response.data
}

/** Create a WIP ECL roll and its out-movement in one request. */
export const addEclRoll = async (
  jobCardId: number,
  payload: AddPrintedRollPayload
): Promise<AddPrintedRollResponse> => {
  const response = await api.post<AddPrintedRollResponse>(
    `/job-card/${jobCardId}/add-ecl-roll`,
    {
      item_id: payload.itemId,
      rollno: payload.rollno ?? undefined,
      size: payload.size,
      micron: payload.micron,
      netweight: payload.netweight,
      grossweight: payload.grossweight,
      wastage: payload.wastage,
      operator_name: payload.operatorName || undefined,
      shift: payload.shift || undefined,
      remark: payload.remark || undefined,
      ink_gsm: payload.inkGsm,
      trim_wastage: payload.trimWastage ?? undefined,
      lumps_wastage: payload.lumpsWastage ?? undefined,
      ecl_output_wastage: payload.eclOutputWastage ?? undefined,
      grade_id: payload.gradeId ?? undefined,
      parent_roll_ids: payload.parentRollIds?.length ? payload.parentRollIds : undefined,
      parent_balance_weights: payload.parentBalanceWeights,
      parent_wastages: payload.parentWastages,
      parent_semi_consumed: payload.parentSemiConsumed,
      weight_at_time: payload.weightAtTime ?? undefined,
    }
  )
  return response.data
}

/** Create a WIP lamination roll and its out-movement in one request. */
export const addLaminationRoll = async (
  jobCardId: number,
  payload: AddPrintedRollPayload
): Promise<AddPrintedRollResponse> => {
  const response = await api.post<AddPrintedRollResponse>(
    `/job-card/${jobCardId}/add-lamination-roll`,
    {
      item_id: payload.itemId,
      rollno: payload.rollno ?? undefined,
      size: payload.size,
      micron: payload.micron,
      netweight: payload.netweight,
      meter: payload.meter ?? undefined,
      grossweight: payload.grossweight,
      wastage: payload.wastage,
      operator_name: payload.operatorName || undefined,
      shift: payload.shift || undefined,
      remark: payload.remark || undefined,
      adhesive_oh: payload.adhesiveOh ?? undefined,
      adhesive_nco: payload.adhesiveNco ?? undefined,
      oh_percent: payload.ohPercent ?? undefined,
      gsm: payload.gsm ?? undefined,
      ply: payload.ply ?? undefined,
      coating_gsm: payload.coatingGsm ?? undefined,
      grade_id: payload.gradeId ?? undefined,
      parent_roll_ids: payload.parentRollIds?.length ? payload.parentRollIds : undefined,
      parent_balance_weights: payload.parentBalanceWeights,
      parent_wastages: payload.parentWastages,
      parent_semi_consumed: payload.parentSemiConsumed,
      weight_at_time: payload.weightAtTime ?? undefined,
    }
  )
  return response.data
}

/** Create a slitting (finished) roll and its out-movement in one request. */
export const addSlittingRoll = async (
  jobCardId: number,
  payload: AddPrintedRollPayload
): Promise<AddPrintedRollResponse> => {
  const response = await api.post<AddPrintedRollResponse>(
    `/job-card/${jobCardId}/add-slitting-roll`,
    {
      item_id: payload.itemId,
      rollno: payload.rollno ?? undefined,
      size: payload.size,
      micron: payload.micron,
      netweight: payload.netweight,
      grossweight: payload.grossweight,
      wastage: payload.wastage,
      trim_wastage: payload.trimWastage ?? undefined,
      coil_rewinding: payload.coilRewinding ?? undefined,
      slit_direction: payload.slitDirection || undefined,
      core_size: payload.coreSize ?? undefined,
      coil_dia: payload.coilDia ?? undefined,
      job_repeat: payload.jobRepeat ?? undefined,
      grade_id: payload.gradeId ?? undefined,
      parent_roll_ids: payload.parentRollIds?.length ? payload.parentRollIds : undefined,
      weight_at_time: payload.weightAtTime ?? undefined,
    }
  )
  return response.data
}

export type SlittingChildPayload = {
  size: number
  netweight: number
  meter?: number
  coilRewinding?: number
  slitDirection?: string
  coreSize?: number
  coilDia?: number
  jobRepeat?: number
}

export type ConsumeSlittingRollPayload = {
  parentRollId: number
  itemId: number
  micron?: number
  gradeId?: number
  size?: number
  meter?: number
  gsm?: number
  mcSpeed?: number
  noOfCuts?: number
  trimWastage?: number
  laminationWastage?: number
  slitterWastage?: number
  eclWastage?: number
  printedWastage?: number
  wastage?: number
  balanceWeight?: number
  operatorName?: string
  shift?: string
  machineId?: number
  children: SlittingChildPayload[]
}

/** Consume the loaded parent and create every finished slit roll in one request. */
export const consumeSlittingRoll = async (
  jobCardId: number,
  payload: ConsumeSlittingRollPayload
): Promise<{ rolls: AddPrintedRollResponse[] }> => {
  const response = await api.post<{ rolls: AddPrintedRollResponse[] }>(
    `/job-card/${jobCardId}/consume-slitting-roll`,
    {
      parent_roll_id: payload.parentRollId,
      item_id: payload.itemId,
      micron: payload.micron,
      grade_id: payload.gradeId ?? undefined,
      size: payload.size ?? undefined,
      meter: payload.meter ?? undefined,
      gsm: payload.gsm ?? undefined,
      mc_speed: payload.mcSpeed ?? undefined,
      no_of_cuts: payload.noOfCuts ?? undefined,
      trim_wastage: payload.trimWastage ?? undefined,
      lamination_wastage: payload.laminationWastage ?? undefined,
      slitter_wastage: payload.slitterWastage ?? undefined,
      ecl_wastage: payload.eclWastage ?? undefined,
      printed_wastage: payload.printedWastage ?? undefined,
      wastage: payload.wastage,
      balance_weight: payload.balanceWeight ?? 0,
      operator_name: payload.operatorName || undefined,
      shift: payload.shift || undefined,
      machine_id: payload.machineId ?? undefined,
      children: payload.children.map((child) => ({
        size: child.size,
        netweight: child.netweight,
        meter: child.meter ?? undefined,
        coil_rewinding: child.coilRewinding ?? undefined,
        slit_direction: child.slitDirection || undefined,
        core_size: child.coreSize ?? undefined,
        coil_dia: child.coilDia ?? undefined,
        job_repeat: child.jobRepeat ?? undefined,
      })),
    }
  )
  return response.data
}

export type UpdateProducedRollPayload = {
  size?: number | null
  micron?: number | null
  netweight?: number | null
  meter?: number | null
  grossweight?: number | null
  wastage?: number | null
  wastageReason?: string | null
  noOfTag?: number | null
  noOfCuts?: number | null
  operatorName?: string | null
  shift?: string | null
  remark?: string | null
  plainWastage?: number | null
  printedWastage?: number | null
  inkGsm?: number | null
  inkGsmByInkWt?: number | null
  adhesiveOh?: number | null
  adhesiveNco?: number | null
  ohPercent?: number | null
  trimWastage?: number | null
  lumpsWastage?: number | null
  eclOutputWastage?: number | null
  eclWastage?: number | null
  laminationWastage?: number | null
  slitterWastage?: number | null
  gsm?: number | null
  ply?: string | null
  coatingGsm?: number | null
  mcSpeed?: number | null
  coilRewinding?: number | null
  slitDirection?: string | null
  coreSize?: number | null
  coilDia?: number | null
  jobRepeat?: number | null
  balanceWeight?: number | null
  parentRollIds?: number[]
  parentBalanceWeights?: Array<number | null>
  parentWastages?: Array<number | null>
}

export function jobCardApiErrorMessage(error: unknown, fallback: string) {
  const detail = (error as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail
  return typeof detail === "string" && detail.trim() ? detail : fallback
}

export const updateProducedRoll = async (
  rollId: number,
  payload: UpdateProducedRollPayload
): Promise<AddPrintedRollResponse> => {
  const body: Record<string, unknown> = {}
  if ("size" in payload) body.size = payload.size
  if ("micron" in payload) body.micron = payload.micron
  if ("netweight" in payload) body.netweight = payload.netweight
  if ("meter" in payload) body.meter = payload.meter
  if ("grossweight" in payload) body.grossweight = payload.grossweight
  if ("wastage" in payload) body.wastage = payload.wastage
  if ("wastageReason" in payload) body.wastage_reason = payload.wastageReason
  if ("noOfTag" in payload) body.no_of_tag = payload.noOfTag
  if ("noOfCuts" in payload) body.no_of_cuts = payload.noOfCuts
  if ("operatorName" in payload) body.operator_name = payload.operatorName
  if ("shift" in payload) body.shift = payload.shift
  if ("remark" in payload) body.remark = payload.remark
  if ("plainWastage" in payload) body.plain_wastage = payload.plainWastage
  if ("printedWastage" in payload) body.printed_wastage = payload.printedWastage
  if ("inkGsm" in payload) body.ink_gsm = payload.inkGsm
  if ("inkGsmByInkWt" in payload) body.ink_gsm_by_ink_wt = payload.inkGsmByInkWt
  if ("adhesiveOh" in payload) body.adhesive_oh = payload.adhesiveOh
  if ("adhesiveNco" in payload) body.adhesive_nco = payload.adhesiveNco
  if ("ohPercent" in payload) body.oh_percent = payload.ohPercent
  if ("trimWastage" in payload) body.trim_wastage = payload.trimWastage
  if ("lumpsWastage" in payload) body.lumps_wastage = payload.lumpsWastage
  if ("eclOutputWastage" in payload) body.ecl_output_wastage = payload.eclOutputWastage
  if ("eclWastage" in payload) body.ecl_wastage = payload.eclWastage
  if ("laminationWastage" in payload) body.lamination_wastage = payload.laminationWastage
  if ("slitterWastage" in payload) body.slitter_wastage = payload.slitterWastage
  if ("gsm" in payload) body.gsm = payload.gsm
  if ("ply" in payload) body.ply = payload.ply
  if ("coatingGsm" in payload) body.coating_gsm = payload.coatingGsm
  if ("mcSpeed" in payload) body.mc_speed = payload.mcSpeed
  if ("coilRewinding" in payload) body.coil_rewinding = payload.coilRewinding
  if ("slitDirection" in payload) body.slit_direction = payload.slitDirection
  if ("coreSize" in payload) body.core_size = payload.coreSize
  if ("coilDia" in payload) body.coil_dia = payload.coilDia
  if ("jobRepeat" in payload) body.job_repeat = payload.jobRepeat
  if ("balanceWeight" in payload) body.balance_weight = payload.balanceWeight
  if (payload.parentRollIds != null) body.parent_roll_ids = payload.parentRollIds
  if (payload.parentBalanceWeights != null) body.parent_balance_weights = payload.parentBalanceWeights
  if (payload.parentWastages != null) body.parent_wastages = payload.parentWastages
  const response = await api.patch<AddPrintedRollResponse>(`/job-card/produced-rolls/${rollId}`, body)
  return response.data
}

export const deleteProducedRoll = async (rollId: number) => {
  await api.delete(`/job-card/produced-rolls/${rollId}`)
}

export const undoLastOutput = async (jobCardId: number) => {
  const response = await api.post<{ ok: boolean; roll_id: number; barcode?: string | null }>(
    `/job-card/${jobCardId}/undo-last-output`,
    { confirm: "undo" }
  )
  return response.data
}

