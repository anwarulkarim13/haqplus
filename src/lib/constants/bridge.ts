// Shared (client + server) constants for the Call & SMS Bridge.

export const BRIDGE_VOICE_PRESETS = ['Normal', 'Deep Male', 'Warm Female', 'Clear Support'] as const;

export const BRIDGE_SMS_MAX_LENGTH = 700;

/** Statuses after which the Android app never reports again. */
export const BRIDGE_TERMINAL_STATUSES = ['ENDED', 'DELIVERED', 'FAILED'] as const;

/** Statuses of a call that is holding the phone line. */
export const BRIDGE_LIVE_CALL_STATUSES = ['DISPATCHED', 'DIALING', 'RINGING', 'IN_CALL'] as const;

export const BRIDGE_STATUS_META: Record<string, { label: string; tone: 'slate' | 'amber' | 'sky' | 'emerald' | 'rose' }> = {
	PENDING: { label: 'অপেক্ষমাণ', tone: 'slate' },
	DISPATCHED: { label: 'ফোনে পাঠানো', tone: 'sky' },
	DIALING: { label: 'ডায়াল হচ্ছে', tone: 'amber' },
	RINGING: { label: 'রিং হচ্ছে', tone: 'amber' },
	IN_CALL: { label: 'কল চলছে', tone: 'emerald' },
	ENDED: { label: 'কল শেষ', tone: 'slate' },
	QUEUED: { label: 'কিউতে', tone: 'sky' },
	SENT: { label: 'পাঠানো হয়েছে', tone: 'amber' },
	DELIVERED: { label: 'ডেলিভারড', tone: 'emerald' },
	FAILED: { label: 'ব্যর্থ', tone: 'rose' }
};

/** An app or recorder that has not polled for this long is shown as offline. */
export const BRIDGE_ONLINE_WINDOW_MS = 2 * 60 * 1000;

/**
 * Counts SMS parts the way Android's SmsManager.divideMessage does:
 * GSM-7 text fits 160 (153 per part), anything else (Bangla) is UCS-2 with 70 (67 per part).
 */
export function countSmsParts(text: string): { chars: number; parts: number; unicode: boolean } {
	const chars = [...text].length;
	const unicode = /[^\x00-\x7F]/.test(text);
	if (chars === 0) return { chars, parts: 0, unicode };
	const single = unicode ? 70 : 160;
	const multi = unicode ? 67 : 153;
	return { chars, parts: chars <= single ? 1 : Math.ceil(chars / multi), unicode };
}
