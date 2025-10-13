// frontend/pages/preferences.js
import { useState, useEffect } from 'react'
import axios from 'axios'
import { useRouter } from 'next/router'
import Loader from '../components/Loader'

export default function Preferences() {
  const [dietChips, setDietChips] = useState([])
  const [dietInput, setDietInput] = useState('')
  const [cuisineChips, setCuisineChips] = useState([])
  const [cuisineInput, setCuisineInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [notification, setNotification] = useState(null) // { type, text }
  const router = useRouter()

  useEffect(() => {
    axios.get('https://rag-chef.onrender.com/preferences')
      .then(res => {
        setDietChips(res.data.diet || [])
        setCuisineChips(res.data.preferredCuisines || [])
      })
      .catch(() => router.push('/login'))
  }, [router])

  function addChipsFromInput(input, setChips, setInput) {
    const items = input.split(',').map(s => s.trim()).filter(Boolean)
    if (!items.length) return
    setChips(prev => Array.from(new Set([...prev, ...items])))
    setInput('')
  }

  function removeChip(idx, setChips) {
    setChips(prev => prev.filter((_, i) => i !== idx))
  }

  async function onSubmit(e) {
    e.preventDefault()
    setLoading(true)
    setNotification(null)
    try {
      const payload = { diet: dietChips, preferredCuisines: cuisineChips }
      const res = await axios.put('https://rag-chef.onrender.com/preferences', payload)
      const prefs = res.data.preferences
      setDietChips(prefs.diet)
      setCuisineChips(prefs.preferredCuisines)
      setNotification({ type: 'success', text: 'Preferences saved.' })
    } catch (err) {
      setNotification({ type: 'error', text: err.response?.data?.detail || 'Save failed.' })
    } finally {
      setLoading(false)
    }
  }

  async function clearPrefs() {
    setLoading(true)
    setNotification(null)
    try {
      const res = await axios.delete('https://rag-chef.onrender.com/preferences')
      const prefs = res.data.preferences
      setDietChips(prefs.diet)
      setCuisineChips(prefs.preferredCuisines)
      setDietInput('')
      setCuisineInput('')
      setNotification({ type: 'error', text: 'Preferences reset.' })
    } catch (err) {
      setNotification({ type: 'error', text: err.response?.data?.detail || 'Reset failed.' })
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="card max-w-md mx-auto mt-8 p-6">
      <h2 className="text-xl font-semibold mb-4 dark:text-black">Your Preferences</h2>

      {notification && (
        <div
          className={`notification mb-4 p-3 rounded ${
            notification.type === 'success'
              ? 'bg-green-100 text-green-800'
              : 'bg-red-100 text-red-800'
          }`}
        >
          {notification.text}
        </div>
      )}

      <form onSubmit={onSubmit} className="space-y-6">
        {/* Dietary restrictions */}
        <div>
          <label className="block text-sm font-medium mb-1 dark:text-black">Dietary restrictions</label>
          <div className="flex gap-2 mb-2">
            <input
              value={dietInput}
              onChange={e => setDietInput(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  addChipsFromInput(dietInput, setDietChips, setDietInput)
                }
              }}
              placeholder="e.g., vegetarian, gluten-free"
              className="flex-1 border rounded px-3 py-2 dark:placeholder:text-gray-600 dark:border-black"
            />
            <button
              type="button"
              onClick={() => addChipsFromInput(dietInput, setDietChips, setDietInput)}
              className="bg-rose-500 text-white px-4 py-2 rounded cursor-pointer"
            >
              Add
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {dietChips.map((chip, idx) => (
              <div
                key={idx}
                className="flex items-center gap-1 border border-gray-300 rounded-full px-3 py-1 bg-white shadow-sm"
              >
                <span className="text-sm">{chip}</span>
                <button
                  type="button"
                  onClick={() => removeChip(idx, setDietChips)}
                  className="text-gray-400 hover:text-red-500"
                  title="Remove"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Preferred cuisines */}
        <div>
          <label className="block text-sm font-medium mb-1 dark:text-black">Preferred cuisines</label>
          <div className="flex gap-2 mb-2">
            <input
              value={cuisineInput}
              onChange={e => setCuisineInput(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  addChipsFromInput(cuisineInput, setCuisineChips, setCuisineInput)
                }
              }}
              placeholder="e.g., Italian, Thai, Mexican"
              className="flex-1 border rounded px-3 py-2 dark:placeholder:text-gray-600 dark:border-black"
            />
            <button
              type="button"
              onClick={() => addChipsFromInput(cuisineInput, setCuisineChips, setCuisineInput)}
              className="bg-rose-500 text-white px-4 py-2 rounded cursor-pointer"
            >
              Add
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {cuisineChips.map((chip, idx) => (
              <div
                key={idx}
                className="flex items-center gap-1 border border-gray-300 rounded-full px-3 py-1 bg-white shadow-sm"
              >
                <span className="text-sm">{chip}</span>
                <button
                  type="button"
                  onClick={() => removeChip(idx, setCuisineChips)}
                  className="text-gray-400 hover:text-red-500"
                  title="Remove"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Actions */}
        <div className="flex justify-between items-center">
          <button
            type="button"
            onClick={clearPrefs}
            disabled={loading}
            className="text-red-500 px-4 py-2 border rounded cursor-pointer"
          > 
            Reset to defaults
          </button>
          <button
            type="submit"
            disabled={loading}
            className="bg-rose-500 text-white px-4 py-2 rounded flex items-center cursor-pointer"
          >
            {loading ? <Loader text="Saving…" /> : 'Save Preferences'}
          </button>
        </div>
      </form>
    </div>
  )
}
