// frontend/components/CameraCapture.js
'use client'

import { useEffect, useRef, useState } from 'react'
import axios from 'axios'

export default function CameraCapture({ onTags, autoStart = false, compact = true }) {
  const videoRef = useRef(null)
  const streamRef = useRef(null)

  const [running, setRunning] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)

  const [devices, setDevices] = useState([])          // [{deviceId,label}]
  const [selectedId, setSelectedId] = useState(null)  // chosen camera id

  // Enumerate cameras and prefer “environment”, otherwise first
  useEffect(() => {
    let mounted = true

    async function init() {
      try {
        let devs = await navigator.mediaDevices.enumerateDevices()
        let cams = devs.filter(d => d.kind === 'videoinput')

        // Unlock labels if needed
        if (cams.some(c => !c.label)) {
          const tmp = await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
          tmp.getTracks().forEach(t => t.stop())
          devs = await navigator.mediaDevices.enumerateDevices()
          cams = devs.filter(d => d.kind === 'videoinput')
        }

        const preferred =
          cams.find(c => /back|rear|environment/i.test(c.label))?.deviceId ||
          cams[0]?.deviceId || null

        if (!mounted) return
        setDevices(cams.map(c => ({ deviceId: c.deviceId, label: c.label || 'Camera' })))
        setSelectedId(preferred)

        if (autoStart && preferred) await start(preferred)
      } catch {
        if (!mounted) return
        setErr('No camera available or permission denied.')
      }
    }

    init()
    return () => { mounted = false; stop() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function start(deviceId) {
    setErr(null)
    stop()

    const flexible = deviceId
      ? { video: { deviceId: { exact: deviceId } }, audio: false }
      : { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false }

    try {
      let stream
      try {
        stream = await navigator.mediaDevices.getUserMedia(flexible)
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
      }

      streamRef.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play()
      }
      setRunning(true)
    } catch {
      setErr('Could not start camera.')
      setRunning(false)
    }
  }

  function stop() {
    try { streamRef.current?.getTracks()?.forEach(t => t.stop()) } catch {}
    streamRef.current = null
    setRunning(false)
  }

  function handleSelect(e) {
    const id = e.target.value || null
    setSelectedId(id)
    if (running) start(id)
  }

  function switchCamera() {
    if (!devices.length) return
    const idx = Math.max(0, devices.findIndex(d => d.deviceId === selectedId))
    const next = devices[(idx + 1) % devices.length]
    setSelectedId(next.deviceId)
    if (running) start(next.deviceId)
  }

  async function captureAndDetect() {
    if (!videoRef.current) return
    setBusy(true)
    setErr(null)
    try {
      const v = videoRef.current
      const w = v.videoWidth || 640
      const h = v.videoHeight || 480
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')
      ctx.drawImage(v, 0, 0, w, h)
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.9))
      const form = new FormData()
      form.append('file', blob, 'frame.jpg')

      const res = await axios.post('https://rag-chef.onrender.com/ingredients/detect/image', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      const names = (res.data?.detected || []).map(d => d?.name).filter(Boolean)
      if (!names.length) setErr('No ingredients recognized.')
      onTags?.(names)
    } catch {
      setErr('Failed to analyze frame.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-xl border border-gray-200 dark:border-gray-700 p-3 bg-white/70 dark:bg-gray-900/60">
      {/* Header: wraps on small widths, never overflows */}
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-sm font-semibold text-gray-800 dark:text-gray-200">
          Camera
        </label>

        <select
          value={selectedId || ''}
          onChange={handleSelect}
          className="min-w-[8rem] max-w-full text-xs px-2 py-1 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-200"
          title="Choose camera"
        >
          {devices.length ? (
            devices.map(d => (
              <option key={d.deviceId} value={d.deviceId}>{d.label || 'Camera'}</option>
            ))
          ) : (
            <option value="">No camera</option>
          )}
        </select>

        {devices.length > 1 && (
          <button
            onClick={switchCamera}
            className="text-xs px-2 py-1 rounded-md border border-gray-300 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800 text-gray-800 dark:text-gray-200"
          >
            Switch
          </button>
        )}

        <div className="ml-auto flex items-center gap-2">
          {!running ? (
            <button
              onClick={() => start(selectedId)}
              className="text-xs px-3 py-1 rounded-md border border-gray-300 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800 text-gray-800 dark:text-gray-200"
            >
              Start
            </button>
          ) : (
            <button
              onClick={stop}
              className="text-xs px-3 py-1 rounded-md border border-gray-300 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800 text-gray-800 dark:text-gray-200"
            >
              Stop
            </button>
          )}
        </div>
      </div>

      {/* Video */}
      <video
        ref={videoRef}
        className={`mt-2 w-full ${compact ? 'h-40' : 'h-56'} rounded-lg object-cover bg-black`}
        playsInline
        muted
      />

      {/* Actions */}
      <div className="mt-3 flex items-center gap-2">
        <button
          onClick={captureAndDetect}
          disabled={!running || busy}
          className="px-3 py-1.5 rounded-md bg-amber-500 hover:bg-amber-600 text-white disabled:opacity-60"
        >
          {busy ? 'Detecting…' : 'Capture & Detect'}
        </button>
        {err && <span className="text-xs text-red-500">{err}</span>}
      </div>
    </div>
  )
}
