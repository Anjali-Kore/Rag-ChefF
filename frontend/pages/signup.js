// frontend/pages/signup.js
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

export default function Signup() {
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const router = useRouter()

  async function onSubmit(e) {
    e.preventDefault()
    setLoading(true)
    try {
      const api = makeApi()

      // Create account; backend should set auth cookie
      await api.post('/api/signup', { username, email, password })

      // Verify session by hitting a protected route
      await api.get('/api/recipes/my')

      router.push('/')
    } catch (err) {
      const msg =
        err.response?.data?.detail ||
        err.response?.data?.message ||
        err.message
      alert('Error: ' + msg)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="container">
      <div className="card max-w-md mx-auto">
        <h2 className="text-xl font-semibold mb-2 dark:text-black">Create an account</h2>
        <form onSubmit={onSubmit} className="space-y-3">
          <input
            value={username}
            onChange={e => setUsername(e.target.value)}
            placeholder="Username"
            className="w-full border rounded px-3 py-2 dark:text-black dark:placeholder:text-gray-600 dark:border-black"
            required
            autoComplete="username"
          />
          <input
            value={email}
            onChange={e => setEmail(e.target.value)}
            type="email"
            placeholder="Email"
            className="w-full border rounded px-3 py-2 dark:text-black dark:placeholder:text-gray-600"
            required
            autoComplete="email"
          />
          <input
            value={password}
            onChange={e => setPassword(e.target.value)}
            type="password"
            placeholder="Password"
            className="w-full border rounded px-3 py-2 dark:placeholder:text-gray-600"
            required
            autoComplete="new-password"
          />
          <div className="flex justify-end">
            <button
              type="submit"
              className="bg-rose-500 text-white px-4 py-2 rounded dark:text-black"
              disabled={loading}
            >
              {loading ? 'Creating…' : 'Create account'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
