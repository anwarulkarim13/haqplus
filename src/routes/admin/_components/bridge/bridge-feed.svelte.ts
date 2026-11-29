import { BRIDGE_ONLINE_WINDOW_MS, BRIDGE_TERMINAL_STATUSES } from '#lib/constants/bridge';

export interface BridgeCommandView {
	id: string;
	orderId: string | null;
	type: 'CALL' | 'SMS';
	phone: string;
	message: string | null;
	simSlot: number;
	voicePreset: string | null;
	status: string;
	audioRoute: string | null;
	recordingUrl: string | null;
	durationSec: number | null;
	error: string | null;
	createdBy: string | null;
	createdAt: number;
	updatedAt: number;
}

export interface BridgeDefaults {
	simSlot: number;
	voicePreset: string;
}

export interface BridgeStats {
	calls: number;
	sms: number;
	failed: number;
	pending: number;
}

type ApiResult = { ok: true; command: BridgeCommandView } | { ok: false; message: string };

const TERMINAL = new Set<string>(BRIDGE_TERMINAL_STATUSES);

export function isTerminalStatus(status: string): boolean {
	return TERMINAL.has(status);
}

export function isOnline(lastSeenAt: number | null | undefined): boolean {
	return Boolean(lastSeenAt) && Date.now() - Number(lastSeenAt) < BRIDGE_ONLINE_WINDOW_MS;
}

export function timeAgo(ms: number | null | undefined): string {
	if (!ms) return 'কখনো না';
	const sec = Math.max(0, Math.round((Date.now() - ms) / 1000));
	if (sec < 10) return 'এইমাত্র';
	if (sec < 60) return `${sec} সেকেন্ড আগে`;
	const min = Math.round(sec / 60);
	if (min < 60) return `${min} মিনিট আগে`;
	const hr = Math.round(min / 60);
	if (hr < 24) return `${hr} ঘণ্টা আগে`;
	return new Date(ms).toLocaleString('bn-BD', { dateStyle: 'medium', timeStyle: 'short' });
}

export function formatDuration(sec: number | null | undefined): string {
	if (!sec || sec <= 0) return '';
	const total = Math.round(sec);
	const m = Math.floor(total / 60);
	const s = total % 60;
	return `${m}:${String(s).padStart(2, '0')}`;
}

async function send(url: string, method: string, body: unknown): Promise<ApiResult> {
	try {
		const res = await fetch(url, {
			method,
			headers: { 'content-type': 'application/json', accept: 'application/json' },
			body: JSON.stringify(body)
		});
		const data = (await res.json().catch(() => ({}))) as { success?: boolean; message?: string; command?: BridgeCommandView };
		if (!res.ok || !data.success || !data.command) {
			return { ok: false, message: data.message || `অনুরোধ ব্যর্থ (HTTP ${res.status})` };
		}
		return { ok: true, command: data.command };
	} catch {
		return { ok: false, message: 'নেটওয়ার্ক সমস্যা, আবার চেষ্টা করুন' };
	}
}

export function createBridgeCommand(payload: {
	type: 'CALL' | 'SMS';
	phone: string;
	message?: string;
	simSlot?: number;
	voicePreset?: string;
	orderId?: string | null;
}): Promise<ApiResult> {
	return send('/api/admin/bridge/commands', 'POST', payload);
}

export function updateBridgeCommand(id: string, action: 'cancel' | 'retry'): Promise<ApiResult> {
	return send(`/api/admin/bridge/commands/${encodeURIComponent(id)}`, 'PATCH', { action });
}

/**
 * Live command feed. Polls fast (2.5s) while a command is still moving, slowly when
 * everything is finished, and barely at all while the tab is hidden.
 */
export class BridgeFeed {
	commands = $state<BridgeCommandView[]>([]);
	enabled = $state(false);
	loaded = $state(false);
	failed = $state(false);
	defaults = $state<BridgeDefaults>({ simSlot: 0, voicePreset: 'Normal' });
	health = $state<{ appLastSeenAt: number | null; recorderLastSeenAt: number | null }>({
		appLastSeenAt: null,
		recorderLastSeenAt: null
	});
	stats = $state<BridgeStats | null>(null);
	/** Bumped every few seconds so "x seconds ago" labels stay fresh without refetching. */
	tick = $state(0);

	hasLive = $derived(this.commands.some((c) => !isTerminalStatus(c.status)));

	#params: { orderId?: string | null; limit?: number; stats?: boolean };
	#timer: ReturnType<typeof setTimeout> | null = null;
	#ticker: ReturnType<typeof setInterval> | null = null;
	#running = false;
	#inFlight = false;

	constructor(params: { orderId?: string | null; limit?: number; stats?: boolean } = {}) {
		this.#params = params;
	}

	#url(): string {
		const q = new URLSearchParams();
		if (this.#params.orderId) q.set('orderId', this.#params.orderId);
		if (this.#params.limit) q.set('limit', String(this.#params.limit));
		if (this.#params.stats) q.set('stats', '1');
		return `/api/admin/bridge/commands?${q}`;
	}

	async refresh(): Promise<void> {
		if (this.#inFlight) return;
		this.#inFlight = true;
		try {
			const res = await fetch(this.#url(), { headers: { accept: 'application/json' } });
			const data = (await res.json()) as any;
			if (!res.ok || !data.success) throw new Error(data.message);
			this.commands = data.commands;
			this.enabled = data.enabled;
			this.defaults = data.defaults;
			this.health = data.health;
			if (data.stats) this.stats = data.stats;
			this.failed = false;
		} catch {
			this.failed = true;
		} finally {
			this.loaded = true;
			this.#inFlight = false;
		}
	}

	/** Shows a just-created or just-changed command at once, before the next poll. */
	upsert(command: BridgeCommandView): void {
		const i = this.commands.findIndex((c) => c.id === command.id);
		if (i >= 0) this.commands[i] = command;
		else this.commands = [command, ...this.commands];
		this.#reschedule(1500);
	}

	#onVisibility = () => {
		if (!document.hidden) this.#reschedule(0);
	};

	#reschedule(delay?: number): void {
		if (!this.#running) return;
		if (this.#timer) clearTimeout(this.#timer);
		const next = delay ?? (document.hidden || !this.enabled ? 60_000 : this.hasLive ? 2500 : 15_000);
		this.#timer = setTimeout(async () => {
			await this.refresh();
			this.#reschedule();
		}, next);
	}

	start(): () => void {
		if (this.#running) return () => this.stop();
		this.#running = true;
		document.addEventListener('visibilitychange', this.#onVisibility);
		this.#ticker = setInterval(() => (this.tick += 1), 5000);
		this.#reschedule(0);
		return () => this.stop();
	}

	stop(): void {
		this.#running = false;
		if (this.#timer) clearTimeout(this.#timer);
		if (this.#ticker) clearInterval(this.#ticker);
		this.#timer = null;
		this.#ticker = null;
		if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.#onVisibility);
	}
}
