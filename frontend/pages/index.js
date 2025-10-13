// frontend/pages/index.js
import { useEffect, useRef, useState } from 'react'
import axios from 'axios'
import RecipeCard from '../components/RecipeCard'
import Loader from '../components/Loader'

export default function Home() {
  // -------- Input & chips --------
  const [input, setInput] = useState('')
  const [chips, setChips] = useState([])

  // -------- Loading / notice --------
  const [loading, setLoading] = useState(false)
  const [notice, setNotice] = useState(null) // {type: 'success'|'error', text: string}

  // -------- Generated suggestions (3), save flow --------
  const [candidates, setCandidates] = useState([])
  const [sugExpandedId, setSugExpandedId] = useState(null)
  const [savedRecipe, setSavedRecipe] = useState(null)

  // -------- Recommendations (accordion w/ lazy details) --------
  const [recSummaries, setRecSummaries] = useState([])
  const [expandedId, setExpandedId] = useState(null)
  const [details, setDetails] = useState({})
  const [detailsLoading, setDetailsLoading] = useState(null)

  // -------- Visual detect dropdown --------
  const [detectOpen, setDetectOpen] = useState(false)

  // -------- Upload mode --------
  const [activeDetectTab, setActiveDetectTab] = useState('upload') // 'upload' | 'camera'
  const [uploadFile, setUploadFile] = useState(null)
  const [uploadPreview, setUploadPreview] = useState('')

  // -------- Camera mode --------
  const videoRef  = useRef(null)
  const canvasRef = useRef(null)
  const [devices, setDevices] = useState([])
  const [deviceId, setDeviceId] = useState('')
  const [stream, setStream] = useState(null)

  // ------------------------------------------------------------
  // Lifecycles
  // ------------------------------------------------------------
  useEffect(() => {
    fetchRecommendationSummaries()
    listCams()
    return () => stopCam()
  }, [])

  // Close camera if dropdown closes
  useEffect(() => {
    if (!detectOpen) stopCam()
  }, [detectOpen])

  // ------------------------------------------------------------
  // Utilities
  // ------------------------------------------------------------
  function notify(type, text) {
    setNotice({ type, text })
    setTimeout(() => setNotice(null), 2600)
  }

  function addChipFromInput() {
    const items = input.split(',').map(s => s.trim()).filter(Boolean)
    if (!items.length) return
    setChips(prev => Array.from(new Set([...prev, ...items])))
    setInput('')
  }

  function removeChipAt(idx) {
    setChips(prev => prev.filter((_, i) => i !== idx))
  }

  // ------------------------------------------------------------
  // Camera helpers
  // ------------------------------------------------------------
  async function listCams() {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return
      const all = await navigator.mediaDevices.enumerateDevices()
      const cams = all.filter(d => d.kind === 'videoinput')
      setDevices(cams)
      if (!deviceId && cams[0]) setDeviceId(cams[0].deviceId)
    } catch {
      // ignore
    }
  }

  async function startCam() {
    try {
      // Switching to camera disables upload selection
      clearUpload()
      setActiveDetectTab('camera')

      if (!deviceId) await listCams()
      const constraints = deviceId
        ? { video: { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } } }
        : { video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } }

      const s = await navigator.mediaDevices.getUserMedia(constraints)
      setStream(s)
      if (videoRef.current) {
        videoRef.current.srcObject = s
        await videoRef.current.play()
      }
    } catch (e) {
      notify('error', 'Camera error. Check permissions.')
    }
  }

  function stopCam() {
    try {
      if (stream) {
        stream.getTracks().forEach(t => t.stop())
        setStream(null)
      }
      if (videoRef.current) videoRef.current.srcObject = null
    } catch {
      // ignore
    }
  }

  function switchDevice() {
    if (!devices.length) return
    const idx = Math.max(0, devices.findIndex(d => d.deviceId === deviceId))
    const next = devices[(idx + 1) % devices.length]
    setDeviceId(next?.deviceId || deviceId)
    // Restart camera on the new device if currently streaming
    if (stream) startCam()
  }

  // ------------------------------------------------------------
  // Upload helpers
  // ------------------------------------------------------------
  function clearUpload() {
    setUploadFile(null)
    setUploadPreview(prev => {
      if (prev?.startsWith('blob:')) URL.revokeObjectURL(prev)
      return ''
    })
  }

  function onFileChange(e) {
    const file = e.target.files?.[0]
    if (!file) {
      clearUpload()
      return
    }
    // Switching to upload stops camera
    stopCam()
    setActiveDetectTab('upload')
    setUploadFile(file)
    const url = URL.createObjectURL(file)
    setUploadPreview(prev => {
      if (prev?.startsWith('blob:')) URL.revokeObjectURL(prev)
      return url
    })
  }

  // ------------------------------------------------------------
  // Suggest (3) and Save
  // ------------------------------------------------------------
  async function suggest() {
    if (!chips.length) {
      notify('error', 'Add at least one ingredient.')
      return
    }
    setLoading(true)
    try {
      const res = await axios.post('https://rag-chef.onrender.com/recipes/suggest', { ingredients: chips, preferences: {} })
      const now = Date.now()
      const tagged = (res.data.candidates || []).map((c, i) => ({ ...c, _localId: `cand-${now}-${i}` }))
      setCandidates(tagged)
      setSavedRecipe(null)
      setSugExpandedId(tagged[0]?._localId || null)
      notify('success', 'Here are 3 suggestions — pick your favorite!')
    } catch (e) {
      notify('error', e.response?.data?.detail || 'Could not get suggestions.')
    } finally {
      setLoading(false)
    }
  }

  async function saveCandidate(recipe) {
    setLoading(true)
    try {
      const res = await axios.post('https://rag-chef.onrender.com/recipes/save', {
        title: recipe.title,
        ingredients: recipe.ingredients,
        instructions: recipe.instructions,
        nutrition: recipe.nutrition,
      })
      setSavedRecipe(res.data)
      setCandidates([])
      setSugExpandedId(null)
      await fetchRecommendationSummaries()
      notify('success', 'Recipe saved to your collection.')
    } catch (e) {
      notify('error', e.response?.data?.detail || 'Failed to save recipe.')
    } finally {
      setLoading(false)
    }
  }

  // ------------------------------------------------------------
  // Recommendations
  // ------------------------------------------------------------
  async function fetchRecommendationSummaries() {
    try {
      const res = await axios.get('https://rag-chef.onrender.com/recommendations', { params: { summary: true, limit: 6 } })
      setRecSummaries(res.data.recommendations || [])
      setExpandedId(null)
    } catch {
      setRecSummaries([])
    }
  }

  async function loadDetails(id) {
    setDetailsLoading(id)
    try {
      const res = await axios.get(`https://rag-chef.onrender.com/recipes/${id}`)
      setDetails(prev => ({ ...prev, [id]: res.data }))
    } catch {
      notify('error', 'Could not load recipe details.')
    } finally {
      setDetailsLoading(null)
    }
  }

  function toggleRecExpand(id) {
    const open = expandedId !== id
    setExpandedId(open ? id : null)
    if (open && !details[id]) loadDetails(id)
  }

  // ------------------------------------------------------------
  // Visual detection calls
  // ------------------------------------------------------------
  async function detectFromUpload() {
    if (!uploadFile) return
    const form = new FormData()
    form.append('file', uploadFile)
    try {
      const res = await axios.post('https://rag-chef.onrender.com/ingredients/detect/image', form, {
        headers: { 'Content-Type': 'multipart/form-data' }
      })
      const detected = (res.data.detected || [])
        .filter(d => (d.name || '').trim())
        .map(d => d.name.trim())
      setChips(Array.from(new Set(detected)))
      notify('success', `Detected: ${detected.join(', ') || '—'}`)
    } catch {
      notify('error', 'Image analyze failed.')
    }
  }

  async function captureDetect() {
    const v = videoRef.current
    const c = canvasRef.current
    if (!v || !c) return
    const w = v.videoWidth || 640
    const h = v.videoHeight || 480
    c.width = w
    c.height = h
    const ctx = c.getContext('2d')
    ctx.drawImage(v, 0, 0, w, h)
    const blob = await new Promise(resolve => c.toBlob(resolve, 'image/jpeg', 0.92))
    if (!blob) return notify('error', 'Failed to capture frame.')

    const form = new FormData()
    form.append('file', blob, 'frame.jpg')
    try {
      const res = await axios.post('https://rag-chef.onrender.com/ingredients/detect/camera', form, {
        headers: { 'Content-Type': 'multipart/form-data' }
      })
      const detected = (res.data.detected || [])
        .filter(d => (d.name || '').trim())
        .map(d => d.name.trim())
      setChips(Array.from(new Set(detected)))
      notify('success', `Detected: ${detected.join(', ') || '—'}`)
    } catch {
      notify('error', 'Failed to analyze frame.')
    }
  }

  // ------------------------------------------------------------
  // Render
  // ------------------------------------------------------------
  return (
    <div>
      {/* Notice */}
      {notice && (
        <div className={`mb-4 rounded-xl px-4 py-3 border
          ${notice.type === 'success'
            ? 'bg-green-50 text-green-800 border-green-200 dark:bg-green-900/30 dark:text-green-200 dark:border-green-800'
            : 'bg-red-50 text-red-800 border-red-200 dark:bg-red-900/30 dark:text-red-200 dark:border-red-800'}`}>
          {notice.text}
        </div>
      )}

      {/* Input and chips */}
      <section className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white/80 dark:bg-gray-900/70 backdrop-blur p-4 shadow-sm mb-4">
        <div className="flex gap-2">
          <input
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addChipFromInput() } }}
            placeholder="e.g., chicken, garlic, bread"
            className="flex-1 border rounded-xl px-3 py-2 dark:placeholder:text-gray-500 dark:border-gray-700 dark:bg-gray-800/70"
          />
          <button onClick={addChipFromInput} className="rounded-xl bg-rose-500 hover:bg-rose-600 text-white px-4">
            Add
          </button>
          <button onClick={suggest} className="rounded-xl bg-amber-500 hover:bg-amber-600 text-white px-4">
            Suggest
          </button>
        </div>

        {/* chips */}
        <div className="mt-3 flex flex-wrap gap-2">
          {chips.map((c, i) => (
            <span key={i} className="inline-flex items-center gap-1 px-3 py-1 rounded-full border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800/70">
              <span className="text-sm">{c}</span>
              <button onClick={() => removeChipAt(i)} className="text-gray-400 hover:text-red-500">✕</button>
            </span>
          ))}
        </div>
      </section>

      {/* Visual detect dropdown */}
      <section className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white/80 dark:bg-gray-900/70 backdrop-blur shadow-sm mb-6 overflow-hidden">
        <button
          className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-gray-50 dark:hover:bg-gray-800 transition"
          onClick={() => setDetectOpen(v => !v)}
        >
          <span className="font-semibold">Visual detect</span>
          <svg
            className={`w-5 h-5 transform transition-transform ${detectOpen ? 'rotate-180' : ''}`}
            fill="none" stroke="currentColor" viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
          </svg>
        </button>

        {detectOpen && (
          <div className="p-4 border-t border-gray-200 dark:border-gray-800">
            {/* Tabs */}
            <div className="flex gap-2 mb-3">
              <button
                onClick={() => { setActiveDetectTab('upload'); stopCam() }}
                className={`px-3 py-1 rounded-full border text-sm ${
                  activeDetectTab === 'upload'
                    ? 'bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900'
                    : 'border-gray-300 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800'
                }`}
              >
                Upload
              </button>
              <button
                onClick={() => { setActiveDetectTab('camera'); clearUpload(); }}
                className={`px-3 py-1 rounded-full border text-sm ${
                  activeDetectTab === 'camera'
                    ? 'bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900'
                    : 'border-gray-300 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800'
                }`}
              >
                Camera
              </button>
            </div>

            {/* Upload mode */}
            {activeDetectTab === 'upload' && (
              <div>
                <div className="text-sm font-medium mb-2">Upload a photo</div>
                <input
                  type="file"
                  accept="image/*"
                  disabled={!!stream}
                  onChange={onFileChange}
                />
                <div className="mt-3 rounded-xl overflow-hidden border dark:border-gray-700 bg-black/60">
                  {uploadPreview
                    ? <img src={uploadPreview} alt="preview" className="w-full max-h-[420px] object-contain bg-black" />
                    : <div className="h-40 flex items-center justify-center text-sm text-gray-400">No image selected</div>}
                </div>
                <div className="mt-3">
                  <button
                    onClick={detectFromUpload}
                    disabled={!uploadFile}
                    className={`rounded-xl px-4 py-2 ${uploadFile ? 'bg-amber-500 hover:bg-amber-600 text-white' : 'bg-gray-300 text-gray-600 cursor-not-allowed'}`}
                  >
                    Detect Photo
                  </button>
                  {uploadFile && (
                    <button
                      onClick={clearUpload}
                      className="ml-2 rounded-xl border px-3 py-2 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Camera mode */}
            {activeDetectTab === 'camera' && (
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-sm font-medium">Camera</span>
                  <select
                    value={deviceId}
                    onChange={e => setDeviceId(e.target.value)}
                    className="border rounded px-2 py-1 dark:bg-gray-800 dark:border-gray-700"
                  >
                    {devices.map(d => (
                      <option key={d.deviceId} value={d.deviceId}>{d.label || 'Camera'}</option>
                    ))}
                  </select>
                  <button onClick={switchDevice} className="px-3 py-1 rounded border dark:border-gray-700">Switch</button>
                  <button onClick={startCam} className="px-3 py-1 rounded border dark:border-gray-700">Start</button>
                  <button onClick={stopCam} className="px-3 py-1 rounded border dark:border-gray-700">Stop</button>
                </div>

                <div className="rounded-lg overflow-hidden border dark:border-gray-700">
                  <video ref={videoRef} playsInline muted className="w-full h-[260px] bg-black object-cover" />
                  <canvas ref={canvasRef} className="hidden" />
                </div>

                <button
                  onClick={captureDetect}
                  className="mt-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-white px-4 py-2"
                >
                  Capture &amp; Detect
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Loader */}
      {loading && (
        <div className="mb-4">
          <Loader text="Working…" />
        </div>
      )}

      {/* 3 Suggestions as accordion */}
      {candidates.length > 0 && (
        <section className="mt-6">
          <h2 className="text-lg font-semibold mb-3">Suggestions (pick one)</h2>
          <div className="space-y-2">
            {candidates.map((r) => {
              const isOpen = sugExpandedId === r._localId
              const ingPreview = (r.ingredients || []).slice(0, 3).join(', ')
              return (
                <div key={r._localId} className="rounded-2xl border border-gray-200 dark:border-gray-800 overflow-hidden">
                  <button
                    onClick={() => setSugExpandedId(prev => prev === r._localId ? null : r._localId)}
                    className="w-full text-left p-4 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 transition flex items-center justify-between"
                  >
                    <div>
                      <div className="font-medium text-gray-800 dark:text-gray-200">{r.title}</div>
                      {ingPreview && (
                        <div className="mt-0.5 text-xs text-gray-600 dark:text-gray-400">
                          Key ingredients: {ingPreview}{(r.ingredients?.length || 0) > 3 ? '…' : ''}
                        </div>
                      )}
                    </div>
                    <svg
                      className={`w-5 h-5 text-gray-600 dark:text-gray-300 transform transition-transform ${isOpen ? 'rotate-180' : ''}`}
                      fill="none" stroke="currentColor" viewBox="0 0 24 24"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>
                  {isOpen && (
                    <div className="p-4 bg-white dark:bg-gray-900">
                      <RecipeCard recipe={r} />
                      <div className="mt-4 flex gap-2">
                        <button
                          onClick={() => saveCandidate(r)}
                          className="flex-1 rounded-xl bg-rose-600 hover:bg-rose-500 text-white py-2 transition-colors"
                        >
                          Save this
                        </button>
                        <button
                          onClick={() => {
                            setCandidates(prev => prev.filter(c => c._localId !== r._localId))
                            if (sugExpandedId === r._localId) setSugExpandedId(null)
                          }}
                          className="rounded-xl border border-gray-300 dark:border-gray-700 px-4 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </section>
      )}

      {/* Last saved recipe */}
      {savedRecipe && (
        <section className="mt-8">
          <h2 className="text-lg font-semibold mb-3">Saved recipe</h2>
          <RecipeCard recipe={savedRecipe} />
        </section>
      )}

      {/* Recommendations as Accordion */}
      <section className="mt-8">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold mb-3">Recommended for you</h2>
          <button
            onClick={fetchRecommendationSummaries}
            className="text-sm px-3 py-1 rounded-xl border border-gray-300 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
            title="Refresh"
          >
            Refresh
          </button>
        </div>

        {recSummaries.length === 0 ? (
          <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white/80 dark:bg-gray-900/70 p-4">
            No recommendations yet — save a recipe to get started.
          </div>
        ) : (
          <div className="space-y-2">
            {recSummaries.map((s) => {
              const isOpen = expandedId === s.id
              const rec = details[s.id]
              const isLoading = detailsLoading === s.id
              return (
                <div key={s.id} className="rounded-2xl border border-gray-200 dark:border-gray-800 overflow-hidden">
                  <button
                    onClick={() => toggleRecExpand(s.id)}
                    className="w-full text-left p-4 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 transition flex items-center justify-between"
                  >
                    <div>
                      <div className="font-medium text-gray-800 dark:text-gray-200">{s.title}</div>
                      {s.preview?.ingredients?.length > 0 && (
                        <div className="mt-0.5 text-xs text-gray-600 dark:text-gray-400">
                          Key ingredients: {s.preview.ingredients.join(', ')}
                        </div>
                      )}
                    </div>
                    <svg
                      className={`w-5 h-5 text-gray-600 dark:text-gray-300 transform transition-transform ${isOpen ? 'rotate-180' : ''}`}
                      fill="none" stroke="currentColor" viewBox="0 0 24 24"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>

                  {isOpen && (
                    <div className="p-4 bg-white dark:bg-gray-900">
                      {isLoading ? <Loader text="Loading recipe…" /> : rec && <RecipeCard recipe={rec} />}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
