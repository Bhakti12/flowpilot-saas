export function validatePasswordStrength(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return 'Password must be between 8 and 128 characters long.';
  }
  if (!/[A-Z]/.test(password)) {
    return 'Password must include at least one uppercase letter.';
  }
  if (!/[a-z]/.test(password)) {
    return 'Password must include at least one lowercase letter.';
  }
  if (!/[0-9]/.test(password)) {
    return 'Password must include at least one number.';
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return 'Password must include at least one special character (e.g. @, #, $, !).';
  }
  return '';
}

export function getPasswordChecklist(password) {
  const value = typeof password === 'string' ? password : '';
  return [
    { label: '8+ characters', met: value.length >= 8 },
    { label: '1 uppercase (A-Z)', met: /[A-Z]/.test(value) },
    { label: '1 lowercase (a-z)', met: /[a-z]/.test(value) },
    { label: '1 number (0-9)', met: /[0-9]/.test(value) },
    { label: '1 special (@, #, !)', met: /[^A-Za-z0-9]/.test(value) },
  ];
}
