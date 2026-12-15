/**
 * Film length / weight conversion for RM films.
 *
 * Units:
 * - size (width): mm
 * - micron (thickness): µm
 * - density: g/cm³
 * - netweight: kg
 * - meter (length): m
 *
 * meter = (netweight × 1_000_000) / (density × size × micron)
 * netweight = (meter × density × size × micron) / 1_000_000
 */

const toPositiveNumber = (value: number | string | null | undefined): number | null => {
  if (value == null || value === "") return null
  const n = typeof value === "number" ? value : Number(value)
  return Number.isFinite(n) && n > 0 ? n : null
}

const round2 = (value: number) => Math.round(value * 100) / 100

export const meterFromNetWeight = (
  netweight: number | null | undefined,
  sizeMm: number | null | undefined,
  micron: number | null | undefined,
  density: number | null | undefined
): number | null => {
  const w = toPositiveNumber(netweight)
  const size = toPositiveNumber(sizeMm)
  const thick = toPositiveNumber(micron)
  const d = toPositiveNumber(density)
  if (w == null || size == null || thick == null || d == null) return null
  return Math.round((w * 1_000_000) / (d * size * thick))
}

/** Film GSM (g/m²) = density (g/cm³) × micron (µm). Size is not part of GSM. */
export const filmGsm = (
  density: number | string | null | undefined,
  micron: number | string | null | undefined
): number | null => {
  const d = toPositiveNumber(density)
  const thick = toPositiveNumber(micron)
  if (d == null || thick == null) return null
  return round2(d * thick)
}

export const netWeightFromMeter = (
  meter: number | null | undefined,
  sizeMm: number | null | undefined,
  micron: number | null | undefined,
  density: number | null | undefined
): number | null => {
  const m = toPositiveNumber(meter)
  const size = toPositiveNumber(sizeMm)
  const thick = toPositiveNumber(micron)
  const d = toPositiveNumber(density)
  if (m == null || size == null || thick == null || d == null) return null
  return round2((m * d * size * thick) / 1_000_000)
}

/** Derive film GSM from weight + size + meter when density is missing. */
export const filmGsmFromWeight = (
  weightKg: number | null | undefined,
  sizeMm: number | null | undefined,
  meter: number | null | undefined
): number | null => {
  const w = toPositiveNumber(weightKg)
  const size = toPositiveNumber(sizeMm)
  const m = toPositiveNumber(meter)
  if (w == null || size == null || m == null) return null
  return round2((w * 1_000_000) / (size * m))
}

/**
 * Ink gsm (by ink wt):
 * filmGsm = gsm ?? density×micron ?? from weight/size/meter
 * consumed = input − plain wastage − balance (balance ignored if ≥ input / unset)
 * weightDiff = (output + printed wastage) − consumed
 * inkGsmByInkWt = (weightDiff × filmGsm) / input
 *
 * When balance is unset, this matches (output − input) × gsm / input.
 */
export const inkGsmByInkWt = (params: {
  inputKg: number | null | undefined
  outputKg: number | null | undefined
  plainWastageKg?: number | null
  printedWastageKg?: number | null
  balanceKg?: number | null
  density: number | null | undefined
  micron: number | null | undefined
  gsm?: number | null | undefined
  sizeMm?: number | null | undefined
  meter?: number | null | undefined
}): number | null => {
  const input = toPositiveNumber(params.inputKg)
  const output = toPositiveNumber(params.outputKg)
  if (input == null || output == null) return null

  const gsm =
    toPositiveNumber(params.gsm) ??
    filmGsm(params.density, params.micron) ??
    filmGsmFromWeight(input, params.sizeMm, params.meter)
  if (gsm == null) return null

  const plain = Math.max(0, Number(params.plainWastageKg) || 0)
  const printed = Math.max(0, Number(params.printedWastageKg) || 0)
  const rawBalance = Number(params.balanceKg)
  // Prefill often equals full input; ignore until a real leftover (< input) is set.
  const balance =
    Number.isFinite(rawBalance) && rawBalance > 0 && rawBalance < input ? rawBalance : 0
  const consumed = input - plain - balance
  if (!(consumed > 0)) return null

  const weightDiff = output + printed - consumed
  if (weightDiff <= 0) return 0
  return round2((weightDiff * gsm) / input)
}

export type FilmAutofillChangedField = "netweight" | "meter" | "size" | "micron" | "itemId"

export type FilmAutofillFields = {
  size?: number | null
  micron?: number | null
  netweight?: number | null
  meter?: number | null
  lastFilmInput?: "netweight" | "meter"
}

export type FilmAutofillUpdates = {
  size?: number
  micron?: number
  netweight?: number
  meter?: number
  lastFilmInput?: "netweight" | "meter"
}

/** Fill meter from net weight (or the reverse) for an RM film row. */
export const applyFilmAutofill = (
  row: FilmAutofillFields,
  density: number | string | null | undefined,
  options?: {
    changedField?: FilmAutofillChangedField
    inheritSize?: number | null
    inheritMicron?: number | null
  }
): FilmAutofillUpdates => {
  const inheritSize = options?.changedField === "size" ? undefined : options?.inheritSize
  const inheritMicron = options?.changedField === "micron" ? undefined : options?.inheritMicron
  const size = toPositiveNumber(row.size) ?? toPositiveNumber(inheritSize)
  const micron = toPositiveNumber(row.micron) ?? toPositiveNumber(inheritMicron)
  const updates: FilmAutofillUpdates = {}

  if (toPositiveNumber(row.size) == null && size != null) updates.size = size
  if (toPositiveNumber(row.micron) == null && micron != null) updates.micron = micron

  const changed = options?.changedField
  const preferMeter =
    changed === "meter" || (changed !== "netweight" && row.lastFilmInput === "meter")

  if (changed === "meter") updates.lastFilmInput = "meter"
  if (changed === "netweight") updates.lastFilmInput = "netweight"

  if (preferMeter) {
    const netweight = netWeightFromMeter(row.meter, size, micron, toPositiveNumber(density))
    if (netweight != null) updates.netweight = netweight
    return updates
  }

  const meter = meterFromNetWeight(row.netweight, size, micron, toPositiveNumber(density))
  if (meter != null) {
    updates.meter = meter
    return updates
  }

  const netweight = netWeightFromMeter(row.meter, size, micron, toPositiveNumber(density))
  if (netweight != null) updates.netweight = netweight
  return updates
}

export const formatWeightWithMeter = (
  kg: number | null | undefined,
  meter: number | null | undefined
): string => {
  if (kg == null || !Number.isFinite(Number(kg))) return "—"
  const weight = `${Number(kg).toFixed(2)} kg`
  const meters = meter != null && Number(meter) > 0 ? Math.round(Number(meter)) : null
  return meters != null ? `${weight}  ( ${meters} m)` : weight
}
