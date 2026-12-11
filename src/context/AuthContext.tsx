import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import type { User } from '../types';
import { apiFetch, getStoredToken, setStoredToken } from '../utils/api';

interface AuthCtx {
  user: User | null;
  token: string | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<User>;
  register: (payload: { name: string; email: string; phone?: string; password: string; role?: string }) => Promise<User>;
  logout: () => void;
  refreshUser: () => Promise<void>;
  beginSupportAccess: (ticketId: number) => Promise<void>;
  endSupportAccess: () => Promise<void>;
}

const Context = createContext<AuthCtx>({
  user: null,
  token: null,
  loading: true,
  login: async () => {
    throw new Error('not ready');
  },
  register: async () => {
    throw new Error('not ready');
  },
  logout: () => {},
  refreshUser: async () => {},
  beginSupportAccess: async () => {},
  endSupportAccess: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(getStoredToken);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    const t = getStoredToken();
    if (!t) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const data = await apiFetch<{ user: User }>('/api/auth/me');
      setUser(data.user);
      setToken(t);
    } catch {
      setStoredToken(null);
      setUser(null);
      setToken(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const login = async (email: string, password: string) => {
    const data = await apiFetch<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setStoredToken(data.token);
    setToken(data.token);
    setUser(data.user);
    return data.user;
  };

  const register = async (payload: { name: string; email: string; phone?: string; password: string; role?: string }) => {
    const data = await apiFetch<{ token: string; user: User }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setStoredToken(data.token);
    setToken(data.token);
    setUser(data.user);
    return data.user;
  };

  const beginSupportAccess = async (ticketId: number) => {
    if (sessionStorage.getItem('nc_support_actor')) throw new Error('ابتدا از نشست پشتیبانی فعلی خارج شوید.');
    const data = await apiFetch<{ token: string; user: User }>(`/api/support/tickets/${ticketId}/access`, { method: 'POST', body: '{}' });
    sessionStorage.setItem('nc_support_actor', getStoredToken() || '');
    setStoredToken(data.token); setToken(data.token); setUser(data.user);
  };
  const endSupportAccess = async () => {
    const original = sessionStorage.getItem('nc_support_actor');
    if (!original) return;
    const session = getStoredToken();
    try { await apiFetch('/api/support/end-access', { method: 'POST', headers: { Authorization: `Bearer ${original}` }, body: JSON.stringify({ session }) }); }
    finally { sessionStorage.removeItem('nc_support_actor'); setStoredToken(original); setToken(original); await refreshUser(); }
  };

  const logout = () => {
    sessionStorage.removeItem('nc_support_actor');
    setStoredToken(null);
    setToken(null);
    setUser(null);
  };

  return (
    <Context.Provider value={{ user, token, loading, login, register, logout, refreshUser, beginSupportAccess, endSupportAccess }}>
      {children}
    </Context.Provider>
  );
}

export function useAuth() {
  return useContext(Context);
}
