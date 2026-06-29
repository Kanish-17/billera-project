/**
 * ============================================================
 * api.js — Shared BillEra API client
 *
 * Include this on every page (login.html, admin.html, client.html)
 * via: <script src="api.js"></script>
 *
 * Handles:
 *  - Storing access/refresh tokens (sessionStorage)
 *  - Automatic Authorization header on every call
 *  - Automatic token refresh on 401
 *  - Consistent error handling
 *
 * Configure API_BASE_URL below to point at your running backend.
 * ============================================================
 */

const BillEra = (() => {
  // ---------------------------------------------------------
  // CONFIG — change this if your backend runs elsewhere
  // ---------------------------------------------------------
  const API_BASE_URL = 'http://localhost:4000/api/v1';

  // ---------------------------------------------------------
  // TOKEN STORAGE
  // sessionStorage: cleared when the browser tab closes.
  // If "Remember Me" is checked at login, we use localStorage
  // instead so the session survives browser restarts.
  // ---------------------------------------------------------
  function getStorage() {
    return localStorage.getItem('billera_remember') === 'true' ? localStorage : sessionStorage;
  }

  function setTokens({ accessToken, refreshToken }, rememberMe = false) {
    if (rememberMe) {
      localStorage.setItem('billera_remember', 'true');
    }
    const storage = getStorage();
    if (accessToken) storage.setItem('billera_access_token', accessToken);
    if (refreshToken) storage.setItem('billera_refresh_token', refreshToken);
  }

  function getAccessToken() {
    return getStorage().getItem('billera_access_token');
  }

  function getRefreshToken() {
    return getStorage().getItem('billera_refresh_token');
  }

  function setUser(user) {
    getStorage().setItem('billera_user', JSON.stringify(user));
  }

  function getUser() {
    const raw = getStorage().getItem('billera_user');
    return raw ? JSON.parse(raw) : null;
  }

  function clearSession() {
    ['billera_access_token', 'billera_refresh_token', 'billera_user'].forEach(k => {
      sessionStorage.removeItem(k);
      localStorage.removeItem(k);
    });
    localStorage.removeItem('billera_remember');
  }

  // ---------------------------------------------------------
  // CONTEXT (Branch + Financial Year) — per SRS Section 2.1
  // Stored separately so the sidebar selectors can persist
  // the user's chosen branch/FY across page loads.
  // ---------------------------------------------------------
  function setContext({ branchId, financialYearId }) {
    const storage = getStorage();
    if (branchId) storage.setItem('billera_branch_id', branchId);
    if (financialYearId) storage.setItem('billera_fy_id', financialYearId);
  }

  function getContext() {
    const storage = getStorage();
    return {
      branchId: storage.getItem('billera_branch_id'),
      financialYearId: storage.getItem('billera_fy_id')
    };
  }

  // ---------------------------------------------------------
  // CONTEXT INJECTION
  // SRS 2.1: every operational request must carry branch_id
  // and financial_year_id (snake_case, as read by
  // middleware/resolveContext.js from req.query / req.body).
  // ---------------------------------------------------------
  function withContextQuery(query) {
    const ctx = getContext();
    const merged = { ...(query || {}) };
    if (ctx.branchId && merged.branch_id === undefined) merged.branch_id = ctx.branchId;
    if (ctx.financialYearId && merged.financial_year_id === undefined) merged.financial_year_id = ctx.financialYearId;
    return merged;
  }

  function withContextBody(body) {
    const ctx = getContext();
    const merged = { ...(body || {}) };
    if (ctx.branchId && merged.branch_id === undefined) merged.branch_id = ctx.branchId;
    if (ctx.financialYearId && merged.financial_year_id === undefined) merged.financial_year_id = ctx.financialYearId;
    return merged;
  }

  // ---------------------------------------------------------
  // CORE REQUEST FUNCTION
  // Automatically attaches Authorization header.
  // On 401, attempts ONE token refresh, then retries.
  // ---------------------------------------------------------
  async function request(method, path, { body, query, skipAuth = false, includeContext = true, _isRetry = false } = {}) {
    let url = `${API_BASE_URL}${path}`;

    let effectiveQuery = query;
    let effectiveBody = body;

    if (includeContext && !skipAuth) {
      if (method === 'GET' || method === 'DELETE') {
        effectiveQuery = withContextQuery(query);
      } else {
        effectiveBody = withContextBody(body);
      }
    }

    if (effectiveQuery && Object.keys(effectiveQuery).length > 0) {
      const params = new URLSearchParams();
      Object.entries(effectiveQuery).forEach(([k, v]) => {
        if (v !== undefined && v !== null && v !== '') params.append(k, v);
      });
      const qs = params.toString();
      if (qs) url += `?${qs}`;
    }

    const headers = { 'Content-Type': 'application/json' };
    if (!skipAuth) {
      const token = getAccessToken();
      if (token) headers['Authorization'] = `Bearer ${token}`;
    }

    let response;
    try {
      response = await fetch(url, {
        method,
        headers,
        body: effectiveBody ? JSON.stringify(effectiveBody) : undefined
      });
    } catch (networkErr) {
      throw new ApiError(0, 'Cannot reach the server. Is the backend running on ' + API_BASE_URL + '?', null);
    }

    let json;
    try {
      json = await response.json();
    } catch {
      json = { success: false, message: `Server returned ${response.status}`, data: null };
    }

    // Token expired — try refreshing once
    if (response.status === 401 && !skipAuth && !_isRetry && getRefreshToken()) {
      const refreshed = await tryRefreshToken();
      if (refreshed) {
        return request(method, path, { body, query, skipAuth, includeContext, _isRetry: true });
      }
      // Refresh failed -> force logout
      clearSession();
      window.location.href = 'login.html';
      throw new ApiError(401, 'Session expired. Please log in again.', null);
    }

    if (!response.ok || json.success === false) {
      throw new ApiError(response.status, json.message || 'Request failed', json.errors || null, json);
    }

    return json; // { success, message, data, meta }
  }

  async function tryRefreshToken() {
    try {
      const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: getRefreshToken() })
      });
      const json = await res.json();
      if (res.ok && json.success && json.data?.accessToken) {
        setTokens({ accessToken: json.data.accessToken });
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  class ApiError extends Error {
    constructor(status, message, errors, raw) {
      super(message);
      this.status = status;
      this.errors = errors; // field-level validation errors, e.g. { gstin: "Invalid format" }
      this.raw = raw;
    }
  }

  // ---------------------------------------------------------
  // AUTH METHODS
  // ---------------------------------------------------------
  async function login(email, password, rememberMe = false) {
    const result = await request('POST', '/auth/login', {
      body: { email, password, rememberMe },
      skipAuth: true
    });
    setTokens(result.data, rememberMe);
    setUser(result.data.user);
    return result.data;
  }

  async function logout() {
    try {
      await request('POST', '/auth/logout', { body: { refreshToken: getRefreshToken() } });
    } catch {
      // ignore errors on logout — clear session regardless
    } finally {
      clearSession();
    }
  }

  async function getMe() {
    const result = await request('GET', '/auth/me');
    return result.data;
  }

  function isLoggedIn() {
    return !!getAccessToken();
  }

  /**
   * Call this at the top of admin.html / client.html to enforce
   * authentication. Redirects to login.html if not authenticated.
   */
  function requireAuth() {
    if (!isLoggedIn()) {
      window.location.href = 'login.html';
      return false;
    }
    return true;
  }

  /**
   * Check if the logged-in user has a given role code.
   * Usage: BillEra.hasRole('super_admin')
   */
  function hasRole(roleCode) {
    const user = getUser();
    return !!(user && user.roles && user.roles.includes(roleCode));
  }

  /**
   * Check if the logged-in user is a customer-portal-only user.
   */
  function isCustomerPortalUser() {
    return hasRole('customer_portal');
  }

  // ---------------------------------------------------------
  // CONVENIENCE METHODS — common endpoints
  // (extend this as you wire up more pages)
  // ---------------------------------------------------------
  const api = {
    get: (path, query, opts = {}) => request('GET', path, { query, ...opts }),
    post: (path, body, query, opts = {}) => request('POST', path, { body, query, ...opts }),
    put: (path, body, query, opts = {}) => request('PUT', path, { body, query, ...opts }),
    del: (path, query, opts = {}) => request('DELETE', path, { query, ...opts }),
    request,

    // Auth
    login,
    logout,
    getMe,
    isLoggedIn,
    requireAuth,
    hasRole,
    isCustomerPortalUser,

    // Session
    getUser,
    setUser,
    getAccessToken,
    clearSession,
    setContext,
    getContext,

    ApiError,
    API_BASE_URL
  };

  return api;
})();
