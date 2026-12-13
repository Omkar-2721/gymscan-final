/**
 * Strict Email & Password Validation shared across client and Express backend.
 * - Normalizes (trim + lowercase)
 * - Validates strict RFC-safe format (no spaces, valid domain + TLD)
 * - Suggests corrections for common domain typos (gmial.com -> gmail.com, gmail.co -> gmail.com, etc.)
 * - Rejects known disposable / throwaway email domains
 */

const TYPO_DOMAIN_SUGGESTIONS = {
  'gmial.com': 'gmail.com',
  'gmai.com': 'gmail.com',
  'gamil.com': 'gmail.com',
  'gmaill.com': 'gmail.com',
  'gmail.co': 'gmail.com',
  'gmail.cm': 'gmail.com',
  'gmail.om': 'gmail.com',
  'gmail.con': 'gmail.com',
  'gmaik.com': 'gmail.com',
  'gmali.com': 'gmail.com',
  'gmaol.com': 'gmail.com',
  'gmeil.com': 'gmail.com',
  'yaho.com': 'yahoo.com',
  'yahooo.com': 'yahoo.com',
  'yahoo.co': 'yahoo.com',
  'yahou.com': 'yahoo.com',
  'hotmial.com': 'hotmail.com',
  'hotmai.com': 'hotmail.com',
  'hotmali.com': 'hotmail.com',
  'hotmail.co': 'hotmail.com',
  'outlok.com': 'outlook.com',
  'outloo.com': 'outlook.com',
  'outlock.com': 'outlook.com',
  'outlook.co': 'outlook.com',
  'icoud.com': 'icloud.com',
  'iclud.com': 'icloud.com',
  'protonmial.com': 'protonmail.com',
};

const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com',
  'guerrillamail.com',
  'guerrillamail.org',
  '10minutemail.com',
  '10minutemail.net',
  'tempmail.com',
  'temp-mail.org',
  'throwawaymail.com',
  'yopmail.com',
  'trashmail.com',
  'getnada.com',
  'dispostable.com',
  'fakeinbox.com',
  'maildrop.cc',
  'mintemail.com',
  'sharklasers.com',
  'burnermail.io',
  'example.com',
  'test.com',
  'fake.com',
  'invalid.com',
]);

export function normalizeEmail(raw) {
  return String(raw || '').trim().toLowerCase();
}

export function validateEmailStrict(rawEmail) {
  const email = normalizeEmail(rawEmail);
  if (!email) {
    return { valid: false, email, error: 'Email address is required.', suggestion: null };
  }
  if (/\s/.test(email)) {
    return { valid: false, email, error: 'Email address cannot contain spaces.', suggestion: null };
  }

  const re = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,10}$/;
  if (!re.test(email)) {
    return {
      valid: false,
      email,
      error: 'Enter a valid email address (for example, name@gmail.com).',
      suggestion: null,
    };
  }

  const parts = email.split('@');
  if (parts.length !== 2) {
    return { valid: false, email, error: 'Invalid email format.', suggestion: null };
  }

  const [localPart, domainPart] = parts;
  if (localPart.length < 2 || domainPart.length < 4 || domainPart.includes('..') || domainPart.startsWith('-') || domainPart.endsWith('-')) {
    return { valid: false, email, error: 'Invalid email username or domain.', suggestion: null };
  }

  const suggestedDomain = TYPO_DOMAIN_SUGGESTIONS[domainPart];
  if (suggestedDomain) {
    const suggestedEmail = `${localPart}@${suggestedDomain}`;
    return {
      valid: false,
      email,
      suggestion: suggestedEmail,
      error: `Did you mean ${suggestedEmail}?`,
    };
  }

  if (DISPOSABLE_DOMAINS.has(domainPart)) {
    return {
      valid: false,
      email,
      suggestion: null,
      error: 'Disposable or temporary email domains are not allowed. Use a permanent inbox.',
    };
  }

  const domainLabels = domainPart.split('.');
  const tld = domainLabels[domainLabels.length - 1];
  if (!tld || tld.length < 2 || /^\d+$/.test(tld)) {
    return { valid: false, email, error: 'Email domain must end with a valid top-level domain.', suggestion: null };
  }

  return { valid: true, email, error: null, suggestion: null };
}

export function validatePasswordStrength(password) {
  const pw = String(password || '');
  const hasMinLen = pw.length >= 8;
  const hasLetter = /[a-zA-Z]/.test(pw);
  const hasNumber = /\d/.test(pw);
  const hasSpecialOrUpper = /[^a-zA-Z0-9]/.test(pw) || (/[A-Z]/.test(pw) && /[a-z]/.test(pw));

  let score = 0;
  if (hasMinLen) score += 1;
  if (hasLetter) score += 1;
  if (hasNumber) score += 1;
  if (hasSpecialOrUpper && pw.length >= 10) score += 1;

  const valid = hasMinLen && hasLetter && hasNumber;
  const labels = ['Very Weak', 'Weak', 'Fair', 'Good', 'Strong'];
  const label = labels[Math.min(4, score)];

  let error = null;
  if (!hasMinLen) {
    error = 'Password must be at least 8 characters long.';
  } else if (!hasLetter || !hasNumber) {
    error = 'Password must contain at least one letter and one number.';
  }

  return {
    valid,
    score, // 0..4
    label,
    hasMinLen,
    hasLetter,
    hasNumber,
    error,
  };
}
