import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

const RETURN_KEY = 'stoxy:return-to';
export const GOOGLE_AUTH_URL = `${import.meta.env.VITE_API_URL}/oauth2/authorization/google`;

/** Remember where to send the user once Google hands them back. */
export function rememberReturnPath(path: string) {
    try { sessionStorage.setItem(RETURN_KEY, path); } catch { /* storage blocked */ }
}

/**
 * The backend always redirects to the site root after Google sign-in.
 * Mounted once inside the router: sends the user on to the page they came from.
 */
export function ReturnAfterLogin() {
    const { isLoggedIn } = useAuth();
    const navigate = useNavigate();
    useEffect(() => {
        if (!isLoggedIn) return;
        let to: string | null = null;
        try {
            to = sessionStorage.getItem(RETURN_KEY);
            sessionStorage.removeItem(RETURN_KEY);
        } catch { /* storage blocked */ }
        // Same-origin paths only, so a stored value can never redirect off-site.
        if (to && to.startsWith('/') && !to.startsWith('//') && to !== '/login') navigate(to, { replace: true });
    }, [isLoggedIn, navigate]);
    return null;
}
