const SESSION_TOKEN_KEY = 'ahc_session_token_v1';

export function getSavedSessionToken() {
  try {
    return window.localStorage.getItem(SESSION_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setSavedSessionToken(token) {
  try {
    if (token) {
      window.localStorage.setItem(SESSION_TOKEN_KEY, token);
    } else {
      window.localStorage.removeItem(SESSION_TOKEN_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

async function apiRequest(url, options = {}) {
  const res = await fetch(url, options);
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : {};
  if (!res.ok) {
    const err = new Error(data?.error || 'Request failed');
    err.status = res.status;
    throw err;
  }
  return data;
}

export function apiGetStore() {
  return apiRequest('/api/store');
}

export function apiGetProducts() {
  return apiRequest('/api/products');
}

export function apiRateProduct(productId, rating) {
  return apiRequest(`/api/products/${encodeURIComponent(productId)}/rate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rating }),
  });
}

export function apiSubmitFeedback(payload) {
  return apiRequest('/api/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function apiPlaceOrder(payload) {
  const token = getSavedSessionToken();
  return apiRequest('/api/orders', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { 'X-Session-Token': token } : {}),
    },
    body: JSON.stringify(payload),
  });
}

export async function apiRegisterUser(payload) {
  const data = await apiRequest('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  setSavedSessionToken(data.sessionToken);
  return data.user;
}

export async function apiLoginUser(payload) {
  const data = await apiRequest('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  setSavedSessionToken(data.sessionToken);
  return data.user;
}

export async function apiLogoutUser() {
  const token = getSavedSessionToken();
  if (token) {
    try {
      await apiRequest('/api/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Session-Token': token },
        body: JSON.stringify({ sessionToken: token }),
      });
    } catch {
      // Ignore logout network error
    }
  }
  setSavedSessionToken('');
}

export async function apiGetCurrentUser() {
  const token = getSavedSessionToken();
  if (!token) return null;
  try {
    const data = await apiRequest('/api/auth/me', {
      headers: { 'X-Session-Token': token },
    });
    return data.user;
  } catch (err) {
    if (err.status === 401) {
      setSavedSessionToken('');
    }
    return null;
  }
}

export function apiGetMyOrders() {
  const token = getSavedSessionToken();
  if (!token) return Promise.resolve([]);
  return apiRequest('/api/orders/mine', {
    headers: { 'X-Session-Token': token },
  });
}

export async function apiAdminVerify(pin) {
  try {
    await apiRequest('/api/admin/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin }),
    });
    return true;
  } catch {
    return false;
  }
}

export function apiAdminGetFeedback(pin) {
  return apiRequest('/api/admin/feedback', {
    headers: { 'X-Admin-Pin': pin },
  });
}

export function apiAdminMarkFeedbackRead(pin, id) {
  return apiRequest(`/api/admin/feedback/${encodeURIComponent(id)}/read`, {
    method: 'PATCH',
    headers: { 'X-Admin-Pin': pin },
  });
}

export function apiAdminDeleteFeedback(pin, id) {
  return apiRequest(`/api/admin/feedback/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { 'X-Admin-Pin': pin },
  });
}

export function apiAdminGetOrders(pin) {
  return apiRequest('/api/admin/orders', {
    headers: { 'X-Admin-Pin': pin },
  });
}

export function apiAdminUpdateOrderStatus(pin, id, status) {
  return apiRequest(`/api/admin/orders/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', 'X-Admin-Pin': pin },
    body: JSON.stringify({ status }),
  });
}

export function apiAdminDeleteOrder(pin, id) {
  return apiRequest(`/api/admin/orders/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { 'X-Admin-Pin': pin },
  });
}

export async function apiAdminSaveProduct(pin, product, isNew) {
  const url = isNew ? '/api/admin/products' : `/api/admin/products/${encodeURIComponent(product.id)}`;
  const method = isNew ? 'POST' : 'PUT';
  try {
    await apiRequest(url, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Admin-Pin': pin },
      body: JSON.stringify(product),
    });
    return true;
  } catch {
    return false;
  }
}

export async function apiAdminDeleteProduct(pin, id) {
  try {
    await apiRequest(`/api/admin/products/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { 'X-Admin-Pin': pin },
    });
    return true;
  } catch {
    return false;
  }
}

export function apiAdminSaveSettings(pin, settings) {
  return apiRequest('/api/admin/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Admin-Pin': pin },
    body: JSON.stringify(settings),
  });
}

export function apiAdminGetUsers(pin) {
  return apiRequest('/api/admin/users', {
    headers: { 'X-Admin-Pin': pin },
  });
}

export function apiAdminForceLogoutUser(pin, userId) {
  return apiRequest(`/api/admin/users/${encodeURIComponent(userId)}/logout`, {
    method: 'POST',
    headers: { 'X-Admin-Pin': pin },
  });
}

export function apiAdminDeleteUser(pin, userId) {
  return apiRequest(`/api/admin/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
    headers: { 'X-Admin-Pin': pin },
  });
}
