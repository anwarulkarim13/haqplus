import { getDb } from '#lib/server/db/index';
import { SettingsService } from '#lib/server/services/settings.service';
import { BRIDGE_SETTINGS_GROUP } from '#lib/server/services/bridge.service';

export interface BridgeConfig {
	enabled: boolean;
	siteName: string;
	apiKey: string;
	apiSecret: string;
	defaultSimSlot: number;
	defaultVoicePreset: string;
	/** Epoch ms of the last Android app poll (heartbeat). */
	appLastSeenAt: number;
	/** Epoch ms of the last PC recorder poll (heartbeat). */
	recorderLastSeenAt: number;
}

const MAX_TIMESTAMP_DRIFT_MS = 5 * 60 * 1000;

function timingSafeEqualHex(a: string, b: string): boolean {
	if (a.length !== b.length || a.length === 0) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) {
		diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	}
	return diff === 0;
}

async function computeHmacSha256Hex(secret: string, payload: string): Promise<string> {
	const encoder = new TextEncoder();
	const key = await crypto.subtle.importKey(
		'raw',
		encoder.encode(secret),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign']
	);
	const sigBuffer = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
	const bytes = new Uint8Array(sigBuffer);
	return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Loads `call_sms_bridge` settings from D1 (`store_settings`).
 */
export async function getBridgeConfig(platform: App.Platform | undefined): Promise<{
	db: ReturnType<typeof getDb>;
	config: BridgeConfig;
}> {
	const db = getDb(platform);
	const saved = await SettingsService.getSettingsGroup(db, BRIDGE_SETTINGS_GROUP);
	return {
		db,
		config: {
			enabled: Boolean(saved.enabled ?? false),
			siteName: String(saved.siteName || 'Main Store'),
			apiKey: String(saved.apiKey || ''),
			apiSecret: String(saved.apiSecret || ''),
			defaultSimSlot: Number(saved.defaultSimSlot ?? 0) === 1 ? 1 : 0,
			defaultVoicePreset: String(saved.defaultVoicePreset || 'Normal'),
			appLastSeenAt: Number(saved.appLastSeenAt) || 0,
			recorderLastSeenAt: Number(saved.recorderLastSeenAt) || 0
		}
	};
}

/**
 * Verifies HMAC-SHA256 Bridge request headers (`X-API-KEY`, `X-TIMESTAMP`, `X-SIGNATURE`)
 * against the stored `call_sms_bridge` settings.
 */
export async function authenticateBridgeRequest(
	request: Request,
	platform: App.Platform | undefined,
	signBody: string
): Promise<
	| { ok: true; db: ReturnType<typeof getDb>; config: BridgeConfig }
	| { ok: false; status: number; message: string }
> {
	const { db, config } = await getBridgeConfig(platform);

	if (!config.enabled) {
		return { ok: false, status: 403, message: 'Call & SMS Bridge is disabled in settings' };
	}

	const apiKey = request.headers.get('x-api-key')?.trim() || '';
	const timestamp = request.headers.get('x-timestamp')?.trim() || '';
	const signature = request.headers.get('x-signature')?.trim().toLowerCase() || '';

	if (!config.apiKey || !config.apiSecret || apiKey !== config.apiKey) {
		return { ok: false, status: 401, message: 'Unauthorized: invalid API key' };
	}

	const tsNum = Number(timestamp);
	if (!Number.isFinite(tsNum) || Math.abs(Date.now() - tsNum) > MAX_TIMESTAMP_DRIFT_MS) {
		return { ok: false, status: 401, message: 'Unauthorized: expired or invalid timestamp' };
	}

	const url = new URL(request.url);
	const pathWithQuery = url.pathname + url.search;
	const payload = `${timestamp}:${request.method.toUpperCase()}:${pathWithQuery}:${signBody}`;
	const expected = await computeHmacSha256Hex(config.apiSecret, payload);

	if (!timingSafeEqualHex(signature, expected)) {
		return { ok: false, status: 401, message: 'Unauthorized: invalid signature' };
	}

	return { ok: true, db, config };
}

/** Runs non-critical work after the response when the platform allows it. */
export function runInBackground(platform: App.Platform | undefined, work: Promise<unknown>): Promise<unknown> | void {
	const safe = work.catch((err) => console.warn('Bridge background task failed:', err));
	const ctx = (platform as any)?.ctx;
	if (ctx?.waitUntil) {
		ctx.waitUntil(safe);
		return;
	}
	return safe;
}
