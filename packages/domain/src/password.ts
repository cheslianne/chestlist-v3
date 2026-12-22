/** Same minimum as Supabase Auth (Authentication → Sign In / Providers → Email). Change both together. */
export const MIN_PASSWORD_LENGTH = 12;
export const PASSWORD_HINT = `At least ${MIN_PASSWORD_LENGTH} characters, with a letter and a number.`;

/** What is wrong with a new password, or null when it is fine. */
export function newPasswordProblem(password: string): string | null {
  if (!password) return 'Please create a password.';
  if (password.length < MIN_PASSWORD_LENGTH || !/\p{L}/u.test(password) || !/\d/.test(password)) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters, with a letter and a number.`;
  }
  return null;
}
