// frontend/pages/signup.js
import { useState } from 'react'
import axios from 'axios'
import { useRouter } from 'next/router'

export default function Signup() {
  const [username, setUsername] = useState('')
  const [email, setEmail]       = useState('')   // new!
  const [password, setPassword] = useState('')
  const [loading, setLoading]   = useState(false)
  const router = useRouter()

  async function onSubmit(e) {
    e.preventDefault()
    setLoading(true)
    try {
      // include email in payload
      await axios.post('/signup', { username, email, password })
      // verify session by calling protected endpoint
      await axios.get('/recipes/my')
      router.push('/')
    } catch (err) {
      alert('Error: ' + (err.response?.data?.detail || err.message))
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
          />
          <input
            value={email}
            onChange={e => setEmail(e.target.value)}
            type="email"
            placeholder="Email"
            className="w-full border rounded px-3 py-2 dark:text-black dark:placeholder:text-gray-600"
            required
          />
          <input
            value={password}
            onChange={e => setPassword(e.target.value)}
            type="password"
            placeholder="Password"
            className="w-full border rounded px-3 py-2 dark:placeholder:text-gray-600"
            required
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
