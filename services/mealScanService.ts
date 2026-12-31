import { parseMealAnalysis } from '@/lib/scan/analysis';
import { ScanError } from '@/lib/scan/errors';
import { analyzeWithGemini, describeWithGemini, directApiKey } from '@/lib/scan/geminiDirect';
import type { MealAnalysis } from '@/types';

export { ScanError };

/**
 * Two ways to the model, same result either way:
 * - A build made with EXPO_PUBLIC_GEMINI_API_KEY (TestFlight, personal builds)
 *   asks Gemini directly from the device.
 * - Otherwise the app calls its own /api/analyze-meal function (hosted with
 *   the web app), which holds the key server-side.
 *
 * A key baked into a build cannot be changed once the build is on a phone,
 * so when Gemini turns that key away (revoked, expired, out of quota) the
 * app tries the server function before giving up.
 */

/** Empty on the web, where the API shares the app's origin; set for native builds. */
const API_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL ?? '';

const UNREADABLE = 'The photo scanner sent back something we couldn’t read. Please try again.';

async function postToServer(path: string, payload: unknown, signal?: AbortSignal): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
  } catch {
    throw new ScanError('network', 'You appear to be offline. Check your connection and try again.');
  }

  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = typeof body === 'object' && body !== null ? (body as { error?: { code?: unknown; message?: unknown } }).error : undefined;
    const code = typeof error?.code === 'string' ? error.code : 'http_error';
    const message = typeof error?.message === 'string' ? error.message : 'The photo scanner had a problem. Please try again.';
    throw new ScanError(code, message);
  }
  return body;
}

/** Failures that are about this build's key or Google's side, which the server function may not share. */
const WORTH_THE_SERVER = new Set(['not_configured', 'upstream_error', 'rate_limited']);

/** Asks Gemini from the device when the build has a key, and the server when it has none or the key fails. */
async function ask(direct: (apiKey: string) => Promise<unknown>, viaServer: () => Promise<unknown>): Promise<unknown> {
  const apiKey = directApiKey();
  if (!apiKey) return viaServer();
  try {
    return await direct(apiKey);
  } catch (error) {
    if (!(error instanceof ScanError) || !WORTH_THE_SERVER.has(error.code)) throw error;
    try {
      return await viaServer();
    } catch {
      // The server could not help either; the first failure is the one that explains what happened.
      throw error;
    }
  }
}

export async function analyzeMealPhoto(image: { base64: string; mediaType: string }, signal?: AbortSignal): Promise<MealAnalysis> {
  const raw = await ask(
    (apiKey) => analyzeWithGemini(image, apiKey, signal),
    () => postToServer('/api/analyze-meal', { image: image.base64, mediaType: image.mediaType }, signal)
  );
  const analysis = parseMealAnalysis(raw);
  if (!analysis) throw new ScanError('bad_response', UNREADABLE);
  return analysis;
}

/** The most a description can be; longer than any meal anyone types. */
export const MAX_DESCRIPTION_LENGTH = 500;

/** "2 eggs and toast" → the foods in it, sized and with nutrition, the same shape a photo scan gives. */
export async function analyzeMealDescription(text: string, signal?: AbortSignal): Promise<MealAnalysis> {
  const trimmed = text.trim().slice(0, MAX_DESCRIPTION_LENGTH);
  if (!trimmed) throw new ScanError('bad_request', 'Tell us what you ate first.');
  const raw = await ask(
    (apiKey) => describeWithGemini(trimmed, apiKey, signal),
    () => postToServer('/api/describe-meal', { text: trimmed }, signal)
  );
  const analysis = parseMealAnalysis(raw);
  if (!analysis) throw new ScanError('bad_response', UNREADABLE);
  return analysis;
}
