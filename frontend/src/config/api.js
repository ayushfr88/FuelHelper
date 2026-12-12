// Central API configuration and authenticated fetch helper
export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000';

export function clearStoredAuth() {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    window.dispatchEvent(new Event('auth:unauthorized'));
}

export async function apiFetch(path, options = {}) {
    const { auth = true, headers = {}, ...rest } = options;
    const finalHeaders = { ...headers };

    if (auth) {
        const token = localStorage.getItem('token');
        if (token) {
            finalHeaders['x-auth-token'] = token;
        }
    }

    const url = path.startsWith('http') ? path : `${API_BASE_URL}${path}`;
    const response = await fetch(url, {
        ...rest,
        headers: finalHeaders
    });

    if (response.status === 401 && auth) {
        clearStoredAuth();
    }

    return response;
}
