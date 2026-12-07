import { useCallback, useEffect, useState } from "react"

import {
  clearPrintToken,
  connectPrintServer,
  getPrintToken,
  listPrinters,
  probePrintServer,
  rememberedPrinter,
  rememberPrinter,
  type LocalPrinter,
} from "@/lib/print-server"

export function usePrinterStatus(enabled: boolean) {
  const [online, setOnline] = useState(false)
  const [token, setToken] = useState(() => (typeof window === "undefined" ? "" : getPrintToken()))
  const [printers, setPrinters] = useState<LocalPrinter[]>([])
  const [printerName, setPrinterName] = useState("")
  const [ready, setReady] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [refreshTick, setRefreshTick] = useState(0)

  useEffect(() => {
    if (!enabled) return
    let stop = false

    const refresh = async () => {
      const up = await probePrintServer()
      if (stop) return
      setOnline(up)
      const currentToken = getPrintToken()
      setToken(currentToken)
      if (!up || !currentToken) {
        setPrinters([])
        setReady(false)
        setPrinterName(up ? "Not connected" : "Print server off")
        return
      }
      try {
        const list = (await listPrinters(currentToken)).filter((printer) => printer.canRaw && printer.name)
        if (stop) return
        setPrinters(list)
        const saved = rememberedPrinter()
        const chosen = list.find((printer) => printer.name === saved)?.name || list[0]?.name || ""
        if (chosen) rememberPrinter(chosen)
        setPrinterName(chosen || "No printer")
        setReady(Boolean(chosen))
      } catch (error) {
        const message = error instanceof Error ? error.message.toLowerCase() : ""
        if (message.includes("unauthorized")) {
          clearPrintToken()
          if (!stop) {
            setToken("")
            setPrinters([])
            setReady(false)
            setPrinterName("Not connected")
          }
          return
        }
        if (!stop) {
          setReady(false)
          setPrinterName("Print server")
        }
      }
    }

    void refresh()
    const interval = window.setInterval(() => {
      void refresh()
    }, 5000)
    return () => {
      stop = true
      window.clearInterval(interval)
    }
  }, [enabled, refreshTick])

  const selectPrinter = useCallback((name: string) => {
    rememberPrinter(name)
    setPrinterName(name)
    setReady(true)
  }, [])

  const connectPrinter = useCallback(async () => {
    setConnecting(true)
    try {
      const next = await connectPrintServer()
      setToken(next)
      setRefreshTick((value) => value + 1)
    } finally {
      setConnecting(false)
    }
  }, [])

  const printerAvailable = ready

  return {
    printerName: enabled ? printerName || "Loading..." : "",
    printerAvailable,
    websocketConnected: printerAvailable,
    needsConnect: enabled && online && !token,
    connecting,
    printers,
    selectPrinter,
    connectPrinter,
  }
}
