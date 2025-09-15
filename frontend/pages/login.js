// frontend/pages/login.js
import { useState } from 'react'
import axios from 'axios'
import { useRouter } from 'next/router'

export default function Login() {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const router = useRouter()

  async function onSubmit(e) {
    e.preventDefault()
    setLoading(true)
    try {
      // cookie is set by backend
      await axios.post('/login', { username, password })
      router.push('/')
    } catch (err) {
      alert('Login failed: ' + (err.response?.data?.detail || err.message))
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
        />
        <input
          value={password}
          onChange={e => setPassword(e.target.value)}
          type="password"
          placeholder="password"
          className="w-full border rounded px-3 py-2 dark:text-black dark:placeholder:text-black dark:border-black"
        />
        <div className="flex justify-end">
          <button
            type="submit"
            className="bg-rose-500 text-white px-4 py-2 rounded"
          >
            {loading ? 'Signing in…' : 'Sign in'}
          </button>
        </div>
      </form>
    </div>
  )
}
