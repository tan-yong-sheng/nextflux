// The login page and the auth store must agree on this key: the page saves the
// route a deep link asked for, and the store consumes it after authentication.
export const POST_LOGIN_PATH_KEY = "nextflux:post-login-path";

export function savePostLoginPath(path) {
  try {
    sessionStorage.setItem(POST_LOGIN_PATH_KEY, path);
  } catch {
    // The login flow continues normally if session storage is unavailable.
  }
}

export function clearPostLoginPath() {
  try {
    sessionStorage.removeItem(POST_LOGIN_PATH_KEY);
  } catch {
    // The login flow continues normally if session storage is unavailable.
  }
}

export function takePostLoginPath() {
  try {
    const path = sessionStorage.getItem(POST_LOGIN_PATH_KEY);
    sessionStorage.removeItem(POST_LOGIN_PATH_KEY);
    return path;
  } catch {
    return null;
  }
}
