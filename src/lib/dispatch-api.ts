import api from "./axios"

export type RollDispatch = {
  id: number
  dispatchNumber: string
  rollId: number
  partyId: number | null
  partyName: string | null
  dispatchedAt: string
}

type RollDispatchResponse = {
  id: number
  dispatch_number: string
  roll_id: number
  party_id?: number | null
  party_name?: string | null
  dispatched_at: string
}

export const getDispatchedRollIds = async () => {
  const response = await api.get<number[]>("/dispatch/roll-ids")
  return response.data
}

export const dispatchRoll = async (rollId: number, dispatchDate: string) => {
  const response = await api.post<RollDispatchResponse>("/dispatch/rolls", {
    roll_id: rollId,
    dispatch_date: dispatchDate,
  })
  const row = response.data
  return {
    id: row.id,
    dispatchNumber: row.dispatch_number,
    rollId: row.roll_id,
    partyId: row.party_id ?? null,
    partyName: row.party_name ?? null,
    dispatchedAt: row.dispatched_at,
  } satisfies RollDispatch
}
