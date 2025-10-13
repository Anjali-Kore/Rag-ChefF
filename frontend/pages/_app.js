// frontend/pages/_app.js
'use client'
import '../styles/globals.css'
import Layout from '../components/Layout'
import axios from 'axios'
import { useState, useEffect } from 'react'
import { useRouter } from 'next/router'
import { ThemeProvider } from 'next-themes'

// ------------------------------------------------------------
// Axios base settings + CSRF interceptor (runs once in browser)
// ------------------------------------------------------------
if (typeof window !== 'undefined' && !window.__AXIOS_CSRF_INTERCEPTOR__) {
  window.__AXIOS_CSRF_INTERCEPTOR__ = true

  const baseURL =
    process.env.NEXT_PUBLIC_API_URL ||
    (process.env.NODE_ENV === 'development' ? 'http://localhost:8000' : '/api')

  axios.defaults.baseURL = "https://rag-chef.onrender.com"
  axios.defaults.withCredentials = true

  axios.interceptors.request.use((config) => {
    const method = (config.method || 'get').toLowerCase()
    // Add CSRF header for "unsafe" methods
    if (['post', 'put', 'patch', 'delete'].includes(method)) {
      // read csrf_token cookie without regex
      const parts = document.cookie.split('; ').filter(Boolean)
      const row = parts.find((s) => s.startsWith('csrf_token='))
      const csrf = row ? row.split('=')[1] : null
      if (csrf) {
        if (!config.headers) config.headers = {}
        config.headers['x-csrf-token'] = csrf
      }
    }
    return config
  }, (err) => Promise.reject(err))
}

// ------------------------------------------------------------

export default function App({ Component, pageProps }) {
  const [authed, setAuthed] = useState(false)
  const router = useRouter()

  async function checkAuth() {
    try {
      // a protected endpoint that will 200 if cookie is valid
      await axios.get('/recipes/my')
      setAuthed(true)
    } catch {
      setAuthed(false)
    }
  }

  useEffect(() => {
    // run once on initial load
    checkAuth()

    // re-run after every route change
    router.events.on('routeChangeComplete', checkAuth)
    return () => {
      router.events.off('routeChangeComplete', checkAuth)
    }
  }, [router.events])

  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
      <Layout authed={authed} setAuthed={setAuthed}>
        <Component {...pageProps} />
      </Layout>
    </ThemeProvider>
  )
}
