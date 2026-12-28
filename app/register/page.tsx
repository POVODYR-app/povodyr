'use client';

import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useRouter } from 'next/navigation';

async function linkPayment(accessToken: string) {
  try {
    await fetch('/api/link-payment', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + accessToken },
    });
  } catch {
    // non-blocking
  }
}

export default function RegisterPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
    });

    if (error) {
      setError(error.message);
      setLoading(false);
      return;
    }

    const token = data.session?.access_token;
    if (token) {
      await linkPayment(token);
      router.push('/onboarding');
      return;
    }

    // Email confirmation is on: ask to log in after confirming
    setError('Акаунт створено. Підтвердіть email (якщо прийшов лист) і увійдіть — підписка прив’яжеться автоматично.');
    setLoading(false);
  };

  return (
    <main className="flex min-h-screen flex-col items-center justify-center p-6 bg-slate-900 text-white">
      <div className="w-full max-w-md space-y-6 bg-slate-800 p-8 rounded-xl border border-slate-700 shadow-xl">
        <h1 className="text-2xl font-bold text-center">Створити акаунт POVODYR</h1>
        <p className="text-sm text-slate-300 text-center leading-relaxed">
          Використайте <strong>той самий email</strong>, який вказували при оплаті. Після створення акаунта підписка прив’яжеться автоматично.
        </p>

        {error && (
          <div className="p-3 bg-red-500/20 border border-red-500 text-red-200 text-sm rounded">
            {error}
          </div>
        )}

        <form onSubmit={handleRegister} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-300 mb-1">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoCapitalize="none"
              className="w-full px-4 py-2 rounded bg-slate-900 border border-slate-700 text-white focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-300 mb-1">Пароль</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={6}
              className="w-full px-4 py-2 rounded bg-slate-900 border border-slate-700 text-white focus:outline-none focus:border-blue-500"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 bg-blue-600 hover:bg-blue-500 rounded font-medium transition disabled:opacity-50"
          >
            {loading ? 'Створення...' : 'Створити акаунт'}
          </button>
        </form>

        <a href="/login" className="block text-center text-sm text-sky-300">
          Вже є акаунт? Увійти
        </a>
      </div>
    </main>
  );
}
