// frontend/pages/login.js
import { useState } from 'react'
import axios from 'axios'
import { useRouter } from 'next/router'

function makeApi() {
  const raw = process.env.NEXT_PUBLIC_API_BASE_URL || ''
  const baseURL = raw.replace(/\/$/, '') // no trailing slash
  if (!baseURL) {
    throw new Error('NEXT_PUBLIC_API_BASE_URL is not set')
  }
  return axios.create({
    baseURL,
    withCredentials: true, // send/receive cookies cross-site
    headers: { 'Content-Type': 'application/json' },
  })
}

export default function Login() {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const router = useRouter()

  async function onSubmit(e) {
    e.preventDefault()
    setLoading(true)
    try {
      const api = makeApi()

      // Backend should set the auth cookie on this response
      await api.post('/api/login', { username, password })

      // Optional sanity check that cookie is present / session valid
      await api.get('/api/recipes/my')

      router.push('/')
    } catch (err) {
      const msg =
        err.response?.data?.detail ||
        err.response?.data?.message ||
        err.message
      alert('Login failed: ' + msg)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="card max-w-md mx-auto">
      <h2 className="text-xl font-semibold mb-2 dark:text-black">Welcome back</h2>
      <form onSubmit={onSubmit} className="space-y-3">
        <input
          value={username}
          onChange={e => setUsername(e.target.value)}
          placeholder="username"
          className="w-full border rounded px-3 py-2 dark:text-black dark:placeholder:text-black dark:border-black"
          required
          autoComplete="username"
        />
        <input
          value={password}
          onChange={e => setPassword(e.target.value)}
          type="password"
          placeholder="password"
          className="w-full border rounded px-3 py-2 dark:text-black dark:placeholder:text-black dark:border-black"
          required
          autoComplete="current-password"
        />
        <div className="flex justify-end">
          <button
            type="submit"
            className="bg-rose-500 text-white px-4 py-2 rounded"
            disabled={loading}
          >
            {loading ? 'Signing in…' : 'Sign in'}
          </button>
        </div>
      </form>
    </div>
  )
}
