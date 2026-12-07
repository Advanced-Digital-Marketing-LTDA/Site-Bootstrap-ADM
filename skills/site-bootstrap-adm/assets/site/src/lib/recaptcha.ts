import process from 'node:process';

// reCAPTCHA v3 gives each visit a score from 0 (bot) to 1 (person). Lower scores are rejected.
const MIN_SCORE = 0.5;

type Verdict = { success?: boolean; score?: number; action?: string; 'error-codes'?: string[] };

// Throws when RECAPTCHA_SECRET is missing or Google cannot be reached; the caller turns that into a 503.
// Returns false for a missing, invalid or low-scoring token or the wrong action.
export async function verifyRecaptcha(token: string, action: string): Promise<boolean> {
  const secret = process.env.RECAPTCHA_SECRET;
  if (!secret) throw new Error('RECAPTCHA_SECRET is not set');
  if (!token) return false;
  // RECAPTCHA_VERIFY_URL exists only so the toolkit test can run without Google.
  const response = await fetch(process.env.RECAPTCHA_VERIFY_URL || 'https://www.google.com/recaptcha/api/siteverify', {
    method: 'POST',
    body: new URLSearchParams({ secret, response: token }),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`reCAPTCHA verification answered ${response.status}`);
  const verdict = (await response.json()) as Verdict;
  const codes = verdict['error-codes'] ?? [];
  if (codes.includes('invalid-input-secret') || codes.includes('missing-input-secret')) {
    throw new Error(`RECAPTCHA_SECRET was refused: ${codes.join(',')}`);
  }
  return verdict.success === true && verdict.action === action && (verdict.score ?? 0) >= MIN_SCORE;
}
