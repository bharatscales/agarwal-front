/** Calendar date for a roll label. The sticker date is the day the roll was created. */
export function formatRollCreatedAt(value?: string | Date | null): string {
  if (value == null || value === "") return ""
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ""
  const day = String(date.getDate()).padStart(2, "0")
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const year = String(date.getFullYear())
  return `${day}/${month}/${year}`
}

/** Date to print when the roll is being created now. */
export function newRollCreatedAt(): string {
  return formatRollCreatedAt(new Date())
}
