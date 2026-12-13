import { useEffect, useState } from "react"

import { getPrintToken, getScale } from "@/lib/print-server"

export function useScaleConnection(enabled: boolean) {
  const [scaleWeight, setScaleWeight] = useState<number | null>(null)
  const [scaleWeightError, setScaleWeightError] = useState<string | null>(null)

  useEffect(() => {
    if (!enabled) return
    let stop = false

    const tick = async () => {
      const token = getPrintToken()
      if (!token) {
        if (stop) return
        setScaleWeight(null)
        setScaleWeightError("Not connected")
        return
      }
      try {
        const reading = await getScale(token)
        if (stop) return
        if (reading.connected && reading.weight != null) {
          setScaleWeight(reading.weight)
          setScaleWeightError(null)
          return
        }
        setScaleWeight(null)
        setScaleWeightError("No scale")
      } catch {
        if (stop) return
        setScaleWeight(null)
        setScaleWeightError("Server off")
      }
    }

    void tick()
    const interval = window.setInterval(() => {
      void tick()
    }, 400)
    return () => {
      stop = true
      window.clearInterval(interval)
    }
  }, [enabled])

  return {
    scaleWeight,
    scaleWeightError,
  }
}
