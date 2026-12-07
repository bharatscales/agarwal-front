import api from "./axios"
import {
  clearPrintToken,
  getPrintToken,
  listPrinters,
  printZpl,
  rememberedPrinter,
  rememberPrinter,
} from "./print-server"

export type PrintJobPayload = {
  printer_id?: string | null
  name: string
  template_id?: number | null
  data?: Record<string, any> | null
  copies?: number
}

type PrintJobResponse = {
  id: string
  printer_id?: string | null
  name: string
  template_id?: number | null
  data?: Record<string, any> | null
  status: string
  copies: number
  created_at?: string
}

const localJobs = new Map<string, PrintJobResponse>()

async function choosePrinter(token: string): Promise<string> {
  const printers = (await listPrinters(token)).filter((printer) => printer.canRaw && printer.name)
  const saved = rememberedPrinter()
  const match = printers.find((printer) => printer.name === saved)
  const chosen = match?.name || printers[0]?.name || ""
  if (!chosen) throw new Error("No printer is available in the print server")
  rememberPrinter(chosen)
  return chosen
}

export const createPrintJob = async (payload: PrintJobPayload) => {
  if (!payload.template_id) {
    throw new Error("A label template is required")
  }
  const token = getPrintToken()
  if (!token) {
    throw new Error("Connect the print server before printing")
  }

  const rendered = await api.post<{ zpl: string }>("/print-job/render", {
    template_id: payload.template_id,
    data: payload.data || null,
  })

  let printer = rememberedPrinter()
  if (!printer) printer = await choosePrinter(token)

  try {
    await printZpl({
      token,
      printer,
      zpl: rendered.data.zpl,
      copies: payload.copies || 1,
    })
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error("Print server is not running on this computer")
    }
    const message = error instanceof Error ? error.message : ""
    if (message.toLowerCase().includes("unauthorized")) {
      clearPrintToken()
      throw new Error("Connect the print server before printing")
    }
    if (message.toLowerCase().includes("printer not found")) {
      printer = await choosePrinter(token)
      await printZpl({
        token,
        printer,
        zpl: rendered.data.zpl,
        copies: payload.copies || 1,
      })
    } else {
      throw error
    }
  }

  const job: PrintJobResponse = {
    id: crypto.randomUUID(),
    name: payload.name,
    template_id: payload.template_id,
    data: payload.data,
    status: "done",
    copies: payload.copies || 1,
  }
  localJobs.set(job.id, job)
  return job
}

export const getPrintJob = async (jobId: string) => {
  const local = localJobs.get(jobId)
  if (local) return local
  const response = await api.get<PrintJobResponse>(`/print-job/${jobId}`)
  return response.data
}
