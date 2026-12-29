function validateDeployment() {
  if (!process.env.RENDER) return;
  const { APP_ORIGIN, API_HOST, JWT_SECRET, DATABASE_URL, RESET_TOKEN_SECRET,
    RESEND_API_KEY, EMAIL_FROM, SESSION_COOKIE_SECURE, TRUST_PROXY_HOPS } = process.env;
  if (!APP_ORIGIN || new URL(APP_ORIGIN).origin !== APP_ORIGIN || !APP_ORIGIN.startsWith('https://')) {
    throw new Error('APP_ORIGIN must be the exact HTTPS public origin');
  }
  if (API_HOST !== '0.0.0.0' || SESSION_COOKIE_SECURE === 'false' || !/^[01]$/.test(TRUST_PROXY_HOPS || '')) {
    throw new Error('Configure API_HOST, Secure cookies and the verified ingress proxy hop count');
  }
  if (!DATABASE_URL || !JWT_SECRET || Buffer.byteLength(JWT_SECRET) < 32) {
    throw new Error('DATABASE_URL and a JWT_SECRET of at least 32 bytes are required');
  }
  if ((RESET_TOKEN_SECRET || RESEND_API_KEY || EMAIL_FROM) &&
      (!RESEND_API_KEY || !EMAIL_FROM || !RESET_TOKEN_SECRET ||
       Buffer.byteLength(RESET_TOKEN_SECRET) < 32 || RESET_TOKEN_SECRET === JWT_SECRET)) {
    throw new Error('Configure all recovery email settings with a separate random RESET_TOKEN_SECRET');
  }
}

module.exports = validateDeployment;
