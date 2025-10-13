import { useState } from 'react';
import { useRouter } from 'next/router';
import { api } from '../lib/api';

export default function Signup() {
  const [username, setUsername] = useState('');
  const [email, setEmail]       = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading]   = useState(false);
  const router = useRouter();

  async function onSubmit(e) {
    e.preventDefault();
    setLoading(true);
    try {
      await api.post('/api/signup', { username, email, password }); // sets cookie
      await api.get('/api/recipes/my');                             // cookie round-trip
      router.push('/');
    } catch (err) {
      const msg = err.response?.data?.detail || err.response?.data?.message || err.message;
      alert('Error: ' + msg);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="container">
      <div className="card max-w-md mx-auto">
        <h2 className="text-xl font-semibold mb-2 dark:text-black">Create an account</h2>
        <form onSubmit={onSubmit} className="space-y-3">
          <input value={username} onChange={e=>setUsername(e.target.value)} placeholder="Username" required />
          <input value={email} onChange={e=>setEmail(e.target.value)} type="email" placeholder="Email" required />
          <input value={password} onChange={e=>setPassword(e.target.value)} type="password" placeholder="Password" required />
          <div className="flex justify-end">
            <button type="submit" className="bg-rose-500 text-white px-4 py-2 rounded" disabled={loading}>
              {loading ? 'Creating…' : 'Create account'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
