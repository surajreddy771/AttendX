import { createContext, useContext, useState, useEffect, useCallback } from "react";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser]   = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem("ft_user");
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        // Validate token exists and is not the string "undefined"
        if (parsed?.token && parsed.token !== "undefined") {
          setUser(parsed);
        } else {
          localStorage.removeItem("ft_user");
        }
      } catch {
        localStorage.removeItem("ft_user");
      }
    }
    setReady(true);
  }, []);

  const login = (userData) => {
    setUser(userData);
    localStorage.setItem("ft_user", JSON.stringify(userData));
  };

  const logout = useCallback(() => {
    setUser(null);
    localStorage.removeItem("ft_user");
  }, []);

  // Auto-logout on 401 — called by any fetch that gets a 401
  const authFetch = useCallback(async (url, options = {}) => {
    const token = user?.token;
    const headers = {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    };
    const res = await fetch(url, { ...options, headers });
    if (res.status === 401) {
      logout();
      throw new Error("Session expired. Please log in again.");
    }
    return res;
  }, [user, logout]);

  return (
    <AuthContext.Provider value={{ user, login, logout, ready, authFetch }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);