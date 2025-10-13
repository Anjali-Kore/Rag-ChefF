import { useState } from 'react';
import { useRouter } from 'next/router';
import { api } from '../lib/api';

export default function Login() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading]   = useState(false);
  const router = useRouter();

  async function onSubmit(e) {
    e.preventDefault();
    setLoading(true);
    try {
      await api.post('/api/login', { username, password }); // sets cookie on Render
      await api.get('/api/recipes/my');                     // proves cookie is sent
      router.push('/');
    } catch (err) {
      const msg = err.response?.data?.detail || err.response?.data?.message || err.message;
      alert('Login failed: ' + msg);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="card max-w-md mx-auto">
      <h2 className="text-xl font-semibold mb-2 dark:text-black">Welcome back</h2>
      <form onSubmit={onSubmit} className="space-y-3">
        <input value={username} onChange={e=>setUsername(e.target.value)} placeholder="username" required />
        <input value={password} onChange={e=>setPassword(e.target.value)} type="password" placeholder="password" required />
        <div className="flex justify-end">
          <button type="submit" className="bg-rose-500 text-white px-4 py-2 rounded" disabled={loading}>
            {loading ? 'Signing in…' : 'Sign in'}
          </button>
        </div>
      </form>
    </div>
  );
}
