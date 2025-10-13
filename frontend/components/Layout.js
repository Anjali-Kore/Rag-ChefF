// frontend/components/Layout.js
"use client"

import Link from 'next/link'
import { useEffect, useState } from 'react'
import axios from 'axios'
import { useRouter } from 'next/router'
import { useTheme } from 'next-themes'
import { Sun, Moon } from 'lucide-react'

export default function Layout({ children, authed, setAuthed }) {
  const [mounted, setMounted] = useState(false)
  const router               = useRouter()
  const { resolvedTheme, setTheme } = useTheme()

  // only render icons etc. after client‐side mount
  useEffect(() => {
    setMounted(true)
  }, [])

  function toggleTheme() {
    // resolvedTheme is always 'light' or 'dark'
    setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')
  }

  async function logout() {
    try { await axios.post('https://rag-chef.onrender.com/logout') } catch {}
    setAuthed(false)
    router.push('/login')
  }

  return (
    <div className="min-h-screen bg-white dark:bg-gray-900 transition-colors">
      <header className="bg-white/80 dark:bg-gray-800 backdrop-blur sticky top-0 z-20 border-b dark:border-gray-700">
        <div className="container flex items-center justify-between py-4">
          <Link href="/" className="flex items-center gap-2">
            <div className="w-10 h-10 rounded-md bg-rose-500 text-white font-bold flex items-center justify-center">R</div>
            <div>
              <div className="font-semibold text-gray-900 dark:text-gray-100">RAG Chef</div>
              <div className="text-xs text-gray-500 dark:text-gray-400">Smart recipes from what you have</div>
            </div>
          </Link>

          <nav className="flex items-center gap-4">
            <button
              onClick={toggleTheme}
              className="p-2 rounded hover:bg-gray-200 dark:hover:bg-gray-700 transition"
              aria-label="Toggle dark mode"
            >
              {mounted
                ? (resolvedTheme === 'dark'
                    ? <Sun className="w-5 h-5 text-yellow-400" />
                    : <Moon className="w-5 h-5 text-gray-800" />
                  )
                : <span className="w-5 h-5 inline-block" />
              }
            </button>

            <Link href="/" className="text-sm text-gray-700 dark:text-gray-300">Home</Link>
            {authed && <Link href="/preferences" className="text-sm text-gray-700 dark:text-gray-300">Settings</Link>}

            {authed ? (
              <button onClick={logout} className="text-sm bg-rose-500 text-white px-3 py-1 rounded">
                Logout
              </button>
            ) : (
              <>
                <Link href="/signup" className="text-sm px-3 py-1 rounded border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300">Sign up</Link>
                <Link href="/login" className="text-sm px-3 py-1 rounded bg-rose-500 text-white">Log in</Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="container py-6 text-gray-900 dark:text-gray-100">
        {children}
      </main>

      <footer className="text-center text-sm text-gray-500 dark:text-gray-400 mt-16 mb-8">
        Built with ♥ — extend ML features to impress.
      </footer>
    </div>
  )
}
