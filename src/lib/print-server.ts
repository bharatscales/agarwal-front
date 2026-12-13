const AGENT_URL = "http://127.0.0.1:6969"
const TOKEN_KEY = "agaarwal-print-token"
const PRINTER_KEY = "agaarwal-print-printer"

export type LocalPrinter = {
  name: string
  canRaw?: boolean
}

export type ScaleReading = {
  connected: boolean
  port: string
  baud: number
  weight: number | null
  error: string
}

type LocalInit = RequestInit & { targetAddressSpace?: "loopback" }

export function getPrintToken(): string {
  return localStorage.getItem(TOKEN_KEY) || ""
}

export function rememberedPrinter(): string {
  return localStorage.getItem(PRINTER_KEY) || ""
}

export function rememberPrinter(name: string): void {
  if (name) localStorage.setItem(PRINTER_KEY, name)
  else localStorage.removeItem(PRINTER_KEY)
}

export function clearPrintToken(): void {
  localStorage.removeItem(TOKEN_KEY)
}

async function localFetch(url: string, init: LocalInit = {}): Promise<Response> {
  const plain: LocalInit = { ...init }
  delete plain.targetAddressSpace
  const attempts: LocalInit[] = [plain, { ...plain, targetAddressSpace: "loopback" }]
  let lastError: unknown
  for (const options of attempts) {
    try {
      return await fetch(url, options)
    } catch (error) {
      lastError = error
    }
  }
  throw lastError
}

export async function probePrintServer(): Promise<boolean> {
  const attempts: LocalInit[] = [{}, { mode: "no-cors" }]
  for (const init of attempts) {
    try {
      const response = await localFetch(`${AGENT_URL}/health`, init)
      if (response.type === "opaque" || response.ok) return true
    } catch {
      // Chrome may ask for local-network permission on the next attempt.
    }
  }
  return false
}

export function connectPrintServer(): Promise<string> {
  const origin = location.origin
  return new Promise((resolve, reject) => {
    const popup = window.open(
      `${AGENT_URL}/pair?origin=${encodeURIComponent(origin)}`,
      "printserver-pair",
      "width=440,height=540"
    )
    if (!popup) {
      reject(new Error("Allow popups to connect the print server"))
      return
    }
    const timer = window.setTimeout(() => {
      cleanup()
      reject(new Error("Print server connection timed out"))
    }, 120000)
    function onMessage(event: MessageEvent) {
      if (event.origin !== AGENT_URL) return
      const data = event.data as { type?: string; token?: string } | null
      if (!data || data.type !== "printserver.token" || !data.token) return
      localStorage.setItem(TOKEN_KEY, data.token)
      cleanup()
      resolve(data.token)
    }
    function cleanup() {
      window.clearTimeout(timer)
      window.removeEventListener("message", onMessage)
    }
    window.addEventListener("message", onMessage)
  })
}

export async function getScale(token: string): Promise<ScaleReading> {
  const response = await localFetch(`${AGENT_URL}/scale`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error || "Could not read the scale")
  return {
    connected: Boolean(body.connected),
    port: body.port || "",
    baud: Number(body.baud) || 0,
    weight: typeof body.weight === "number" ? body.weight : null,
    error: body.error || "",
  }
}

export async function listPrinters(token: string): Promise<LocalPrinter[]> {
  const response = await localFetch(`${AGENT_URL}/printers`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error || "Could not list printers")
  return body.printers || []
}

export async function printZpl(params: {
  token: string
  printer: string
  zpl: string
  copies?: number
}): Promise<void> {
  const response = await localFetch(`${AGENT_URL}/print`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${params.token}`,
    },
    body: JSON.stringify({
      printer: params.printer,
      format: "raw",
      copies: params.copies || 1,
      data: bytesToBase64(params.zpl),
    }),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error || "Print failed")
}

function bytesToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ""
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte)
  })
  return btoa(binary)
}
