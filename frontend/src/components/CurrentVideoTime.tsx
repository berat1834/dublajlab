import { useEffect, useState } from 'react'
import type { RefObject } from 'react'

/** The video is often scrolled out of view, so show the second that will be used. */
export function CurrentVideoTime({ videoRef }: { videoRef: RefObject<HTMLVideoElement | null> }) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const read = () => setSeconds(Math.round((videoRef.current?.currentTime ?? 0) * 10) / 10)
    read()
    const timer = window.setInterval(read, 250)
    return () => window.clearInterval(timer)
  }, [videoRef])
  return <span className="tabular-nums">({seconds.toFixed(1)})</span>
}
