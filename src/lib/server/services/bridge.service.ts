import { and, asc, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import type { getDb } from '#lib/server/db/index';
import {
	bridgeCommands,
	type BridgeCommand,
	type BridgeCommandStatus,
	type BridgeCommandType
} from '#lib/server/db/schemas/bridge.schema';
import { SettingsService } from '#lib/server/services/settings.service';
import { R2Service } from '#lib/server/services/r2.service';
import {
	BRIDGE_LIVE_CALL_STATUSES,
	BRIDGE_SMS_MAX_LENGTH,
	BRIDGE_TERMINAL_STATUSES,
	BRIDGE_VOICE_PRESETS
} from '#lib/constants/bridge';

type Db = ReturnType<typeof getDb>;

export const BRIDGE_SETTINGS_GROUP = 'call_sms_bridge';

/** A queued command the phone has not picked up in this time is never sent (no surprise calls hours later). */
const PENDING_EXPIRY_MS = 30 * 60 * 1000;
/** A dispatched command with no status from the app for this long is treated as lost. */
const NO_REPORT_EXPIRY_MS = 15 * 60 * 1000;
/** An IN_CALL row older than this is a call whose ENDED report never arrived. */
const IN_CALL_EXPIRY_MS = 2 * 60 * 60 * 1000;
/** Heartbeat timestamps are written at most this often, to keep D1 writes low. */
const HEARTBEAT_WRITE_INTERVAL_MS = 30 * 1000;
const MAX_PENDING = 50;
const SMS_PER_POLL = 10;

/** Recordings above this are refused: the request has to fit in a Worker's memory. */
export const MAX_RECORDING_BYTES = 80 * 1024 * 1024;

const STATUS_RANK: Record<BridgeCommandStatus, number> = {
	PENDING: 0,
	DISPATCHED: 1,
	DIALING: 2,
	QUEUED: 2,
	RINGING: 3,
	SENT: 3,
	IN_CALL: 4,
	ENDED: 5,
	DELIVERED: 5,
	FAILED: 5
};

const TERMINAL = new Set<string>(BRIDGE_TERMINAL_STATUSES);
const LIVE_CALL = [...BRIDGE_LIVE_CALL_STATUSES] as BridgeCommandStatus[];

export class BridgeValidationError extends Error {}

/**
 * Status reports can arrive out of order (each is its own HTTP request), so a late
 * SENT must not overwrite DELIVERED and nothing may reopen a finished command.
 */
export function canTransition(from: BridgeCommandStatus, to: BridgeCommandStatus): boolean {
	if (from === to) return true;
	if (TERMINAL.has(from)) return false;
	return STATUS_RANK[to] >= STATUS_RANK[from];
}

/** Bangladeshi mobile numbers become 01XXXXXXXXX; other numbers keep their digits (and a leading +). */
export function normalizeBridgePhone(raw: string): string | null {
	const compact = String(raw || '').trim().replace(/[\s\-().]/g, '');
	if (!/^\+?\d{6,15}$/.test(compact)) return null;
	const digits = compact.replace(/^\+/, '');
	if (/^8801[3-9]\d{8}$/.test(digits)) return `0${digits.slice(3)}`;
	if (/^01[3-9]\d{8}$/.test(digits)) return digits;
	if (/^1[3-9]\d{8}$/.test(digits)) return `0${digits}`;
	return compact;
}

function newCommandId(): string {
	return `brc_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
}

export interface CreateBridgeCommandInput {
	type: string;
	phone: string;
	message?: string | null;
	simSlot?: number | null;
	voicePreset?: string | null;
	orderId?: string | null;
	createdBy?: string | null;
}

export interface BridgeCommandView {
	id: string;
	orderId: string | null;
	type: BridgeCommandType;
	phone: string;
	message: string | null;
	simSlot: number;
	voicePreset: string | null;
	status: BridgeCommandStatus;
	audioRoute: string | null;
	recordingUrl: string | null;
	durationSec: number | null;
	error: string | null;
	createdBy: string | null;
	createdAt: number;
	updatedAt: number;
}

export function toCommandView(row: BridgeCommand): BridgeCommandView {
	return {
		id: row.id,
		orderId: row.orderId ?? null,
		type: row.type,
		phone: row.phone,
		message: row.message ?? null,
		simSlot: row.simSlot,
		voicePreset: row.voicePreset ?? null,
		status: row.status,
		audioRoute: row.audioRoute ?? null,
		// Never hand out the R2 key or a public bucket URL: playback goes through the admin route.
		recordingUrl: row.recordingKey || row.recordingUrl ? `/api/admin/bridge/recordings/${row.id}` : null,
		durationSec: row.durationSec ?? null,
		error: row.errorMessage ?? null,
		createdBy: row.createdBy ?? null,
		createdAt: new Date(row.createdAt).getTime(),
		updatedAt: new Date(row.updatedAt).getTime()
	};
}

export class BridgeService {
	static async createCommand(
		db: Db,
		input: CreateBridgeCommandInput,
		defaults: { simSlot: number; voicePreset: string }
	): Promise<BridgeCommand> {
		const type = String(input.type || '').toUpperCase();
		if (type !== 'CALL' && type !== 'SMS') throw new BridgeValidationError('টাইপ CALL অথবা SMS হতে হবে');

		const phone = normalizeBridgePhone(input.phone);
		if (!phone) throw new BridgeValidationError('সঠিক মোবাইল নম্বর দিন');

		let message: string | null = null;
		if (type === 'SMS') {
			message = String(input.message ?? '').trim();
			if (!message) throw new BridgeValidationError('SMS মেসেজ লিখুন');
			if ([...message].length > BRIDGE_SMS_MAX_LENGTH) {
				throw new BridgeValidationError(`SMS সর্বোচ্চ ${BRIDGE_SMS_MAX_LENGTH} অক্ষরের হতে পারে`);
			}
		}

		const simSlot = input.simSlot === undefined || input.simSlot === null ? defaults.simSlot : Number(input.simSlot) === 1 ? 1 : 0;

		let voicePreset: string | null = null;
		if (type === 'CALL') {
			const requested = String(input.voicePreset || defaults.voicePreset || 'Normal');
			voicePreset = (BRIDGE_VOICE_PRESETS as readonly string[]).includes(requested) ? requested : 'Normal';
		}

		const [{ pending }] = await db
			.select({ pending: sql<number>`count(*)` })
			.from(bridgeCommands)
			.where(eq(bridgeCommands.status, 'PENDING'));
		if (Number(pending) >= MAX_PENDING) {
			throw new BridgeValidationError(
				`ইতিমধ্যে ${MAX_PENDING}টি কমান্ড অপেক্ষমাণ। Bridge অ্যাপ অনলাইন আছে কি না দেখুন।`
			);
		}

		const [row] = await db
			.insert(bridgeCommands)
			.values({
				id: newCommandId(),
				orderId: input.orderId ? String(input.orderId) : null,
				type,
				phone,
				message,
				simSlot,
				voicePreset,
				status: 'PENDING',
				createdBy: input.createdBy ? String(input.createdBy).slice(0, 80) : null
			})
			.returning();
		return row;
	}

	/** Closes rows that can no longer progress, so the queue and the PC recorder never get stuck. */
	static async expireStale(db: Db, now = Date.now()): Promise<void> {
		await db
			.update(bridgeCommands)
			.set({
				status: 'FAILED',
				errorMessage: 'মেয়াদোত্তীর্ণ: ৩০ মিনিটের মধ্যে Bridge অ্যাপ কমান্ডটি নেয়নি',
				updatedAt: new Date(now)
			})
			.where(and(eq(bridgeCommands.status, 'PENDING'), lt(bridgeCommands.createdAt, new Date(now - PENDING_EXPIRY_MS))));

		await db
			.update(bridgeCommands)
			.set({ status: 'FAILED', errorMessage: 'ফোন থেকে কোনো স্ট্যাটাস আসেনি', updatedAt: new Date(now) })
			.where(
				and(
					inArray(bridgeCommands.status, ['DISPATCHED', 'DIALING', 'RINGING', 'QUEUED']),
					lt(bridgeCommands.updatedAt, new Date(now - NO_REPORT_EXPIRY_MS))
				)
			);

		await db
			.update(bridgeCommands)
			.set({ status: 'ENDED', errorMessage: 'কল শেষের রিপোর্ট আসেনি', updatedAt: new Date(now) })
			.where(
				and(eq(bridgeCommands.status, 'IN_CALL'), lt(bridgeCommands.updatedAt, new Date(now - IN_CALL_EXPIRY_MS)))
			);
	}

	/**
	 * Hands pending commands to the phone. Only one call goes out at a time and only while
	 * the line is free, so queued calls are dialled one after another instead of failing
	 * with "line busy". The PENDING guard in the UPDATE makes two overlapping polls safe.
	 */
	static async dispatchPending(db: Db): Promise<BridgeCommand[]> {
		await this.expireStale(db);

		const [liveCall] = await db
			.select({ id: bridgeCommands.id })
			.from(bridgeCommands)
			.where(and(eq(bridgeCommands.type, 'CALL'), inArray(bridgeCommands.status, LIVE_CALL)))
			.limit(1);

		const sms = await db
			.select({ id: bridgeCommands.id })
			.from(bridgeCommands)
			.where(and(eq(bridgeCommands.status, 'PENDING'), eq(bridgeCommands.type, 'SMS')))
			.orderBy(asc(bridgeCommands.createdAt))
			.limit(SMS_PER_POLL);

		const calls = liveCall
			? []
			: await db
					.select({ id: bridgeCommands.id })
					.from(bridgeCommands)
					.where(and(eq(bridgeCommands.status, 'PENDING'), eq(bridgeCommands.type, 'CALL')))
					.orderBy(asc(bridgeCommands.createdAt))
					.limit(1);

		const ids = [...calls, ...sms].map((r) => r.id);
		if (ids.length === 0) return [];

		const claimed = await db
			.update(bridgeCommands)
			.set({ status: 'DISPATCHED', updatedAt: new Date() })
			.where(and(inArray(bridgeCommands.id, ids), eq(bridgeCommands.status, 'PENDING')))
			.returning();

		return claimed.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
	}

	static async applyStatusReport(
		db: Db,
		commandId: string,
		report: {
			status: BridgeCommandStatus;
			audioRoute?: string | null;
			voicePreset?: string | null;
			error?: string | null;
		}
	): Promise<{ found: boolean; applied: boolean }> {
		const [current] = await db.select().from(bridgeCommands).where(eq(bridgeCommands.id, commandId)).limit(1);
		if (!current) return { found: false, applied: false };

		const applied = canTransition(current.status, report.status);
		const update: Partial<BridgeCommand> = { updatedAt: new Date() };
		if (applied) update.status = report.status;
		if (report.audioRoute !== undefined) update.audioRoute = report.audioRoute ? String(report.audioRoute).slice(0, 120) : null;
		if (report.voicePreset !== undefined && report.voicePreset) update.voicePreset = String(report.voicePreset).slice(0, 64);
		if (applied && report.error !== undefined) {
			update.errorMessage = report.error ? String(report.error).slice(0, 500) : null;
		}

		// A late report for a finished command only fills in details, it never moves the status.
		await db.update(bridgeCommands).set(update).where(eq(bridgeCommands.id, commandId));
		return { found: true, applied };
	}

	static async getActiveCall(db: Db): Promise<BridgeCommand | null> {
		const [active] = await db
			.select()
			.from(bridgeCommands)
			.where(
				and(
					eq(bridgeCommands.type, 'CALL'),
					eq(bridgeCommands.status, 'IN_CALL'),
					gte(bridgeCommands.updatedAt, new Date(Date.now() - IN_CALL_EXPIRY_MS))
				)
			)
			.orderBy(desc(bridgeCommands.updatedAt))
			.limit(1);
		return active ?? null;
	}

	static async listCommands(
		db: Db,
		filters: { orderId?: string | null; type?: string | null; phone?: string | null; limit?: number } = {}
	): Promise<BridgeCommand[]> {
		const conditions = [];
		if (filters.orderId) conditions.push(eq(bridgeCommands.orderId, filters.orderId));
		if (filters.type === 'CALL' || filters.type === 'SMS') conditions.push(eq(bridgeCommands.type, filters.type));
		if (filters.phone) {
			const phone = normalizeBridgePhone(filters.phone);
			if (phone) conditions.push(eq(bridgeCommands.phone, phone));
		}
		const limit = Math.min(Math.max(Number(filters.limit) || 50, 1), 200);
		return db
			.select()
			.from(bridgeCommands)
			.where(conditions.length ? and(...conditions) : undefined)
			.orderBy(desc(bridgeCommands.createdAt))
			.limit(limit);
	}

	static async getTodayStats(db: Db): Promise<{ calls: number; sms: number; failed: number; pending: number }> {
		// Bangladesh time (UTC+6) decides what "today" is.
		const offset = 6 * 60 * 60 * 1000;
		const startOfDay = new Date(Math.floor((Date.now() + offset) / 86_400_000) * 86_400_000 - offset);
		const [row] = await db
			.select({
				calls: sql<number>`sum(case when ${bridgeCommands.type} = 'CALL' then 1 else 0 end)`,
				sms: sql<number>`sum(case when ${bridgeCommands.type} = 'SMS' then 1 else 0 end)`,
				failed: sql<number>`sum(case when ${bridgeCommands.status} = 'FAILED' then 1 else 0 end)`,
				pending: sql<number>`sum(case when ${bridgeCommands.status} = 'PENDING' then 1 else 0 end)`
			})
			.from(bridgeCommands)
			.where(gte(bridgeCommands.createdAt, startOfDay));
		return {
			calls: Number(row?.calls) || 0,
			sms: Number(row?.sms) || 0,
			failed: Number(row?.failed) || 0,
			pending: Number(row?.pending) || 0
		};
	}

	/** Cancels a command the phone has not taken yet, or closes one stuck without reports. */
	static async closeCommand(db: Db, id: string): Promise<BridgeCommand | null> {
		const [current] = await db.select().from(bridgeCommands).where(eq(bridgeCommands.id, id)).limit(1);
		if (!current) return null;
		if (TERMINAL.has(current.status)) {
			throw new BridgeValidationError('এই কমান্ডটি আগেই শেষ হয়েছে');
		}
		const next: BridgeCommandStatus = current.status === 'IN_CALL' ? 'ENDED' : 'FAILED';
		const [row] = await db
			.update(bridgeCommands)
			.set({
				status: next,
				errorMessage: current.status === 'PENDING' ? 'অ্যাডমিন বাতিল করেছেন' : 'অ্যাডমিন বন্ধ করেছেন',
				updatedAt: new Date()
			})
			.where(and(eq(bridgeCommands.id, id), eq(bridgeCommands.status, current.status)))
			.returning();
		if (!row) throw new BridgeValidationError('স্ট্যাটাস বদলে গেছে, আবার চেষ্টা করুন');
		return row;
	}

	static async retryCommand(
		db: Db,
		id: string,
		createdBy: string | null,
		defaults: { simSlot: number; voicePreset: string }
	): Promise<BridgeCommand | null> {
		const [current] = await db.select().from(bridgeCommands).where(eq(bridgeCommands.id, id)).limit(1);
		if (!current) return null;
		return this.createCommand(
			db,
			{
				type: current.type,
				phone: current.phone,
				message: current.message,
				simSlot: current.simSlot,
				voicePreset: current.voicePreset,
				orderId: current.orderId,
				createdBy
			},
			defaults
		);
	}

	static async storeRecording(
		db: Db,
		platform: App.Platform | undefined,
		input: { commandId: string; file: File; durationSec: number; voicePreset?: string | null }
	): Promise<{ found: boolean; key?: string }> {
		const [current] = await db
			.select()
			.from(bridgeCommands)
			.where(eq(bridgeCommands.id, input.commandId))
			.limit(1);
		if (!current) return { found: false };

		const bucket = R2Service.getBucket(platform);
		if (!bucket || typeof bucket.put !== 'function') {
			throw new Error('R2 storage is not configured');
		}

		const ext = recordingExtension(input.file);
		const month = new Date().toISOString().slice(0, 7);
		// A random part keeps the key unguessable, because the bucket also has a public r2.dev URL.
		const key = `bridge-recordings/${month}/${current.id}-${crypto.randomUUID()}.${ext}`;
		await bucket.put(key, input.file, {
			httpMetadata: { contentType: recordingMimeType(ext), cacheControl: 'private, no-store' },
			customMetadata: { commandId: current.id, phone: current.phone }
		});

		await db
			.update(bridgeCommands)
			.set({
				recordingKey: key,
				recordingUrl: null,
				durationSec: Number.isFinite(input.durationSec) ? Math.max(0, input.durationSec) : null,
				...(input.voicePreset ? { voicePreset: String(input.voicePreset).slice(0, 64) } : {}),
				updatedAt: new Date()
			})
			.where(eq(bridgeCommands.id, current.id));

		if (current.recordingKey && current.recordingKey !== key) {
			try {
				await bucket.delete(current.recordingKey);
			} catch (err) {
				console.warn('Could not delete replaced bridge recording:', err);
			}
		}
		return { found: true, key };
	}

	/** Records when the Android app or PC recorder last called in. Writes at most every 30 seconds. */
	static async touchHeartbeat(
		db: Db,
		key: 'appLastSeenAt' | 'recorderLastSeenAt',
		lastSeen: unknown
	): Promise<void> {
		const previous = Number(lastSeen) || 0;
		const now = Date.now();
		if (now - previous < HEARTBEAT_WRITE_INTERVAL_MS) return;
		await SettingsService.setSetting(db, BRIDGE_SETTINGS_GROUP, key, now);
	}
}

const RECORDING_TYPES: Record<string, string> = {
	wav: 'audio/wav',
	ogg: 'audio/ogg',
	oga: 'audio/ogg',
	opus: 'audio/ogg',
	mp3: 'audio/mpeg',
	m4a: 'audio/mp4',
	webm: 'audio/webm',
	flac: 'audio/flac'
};

export function recordingExtension(file: { name?: string; type?: string }): string {
	const fromName = String(file.name || '').split('.').pop()?.toLowerCase() || '';
	if (RECORDING_TYPES[fromName]) return fromName === 'oga' || fromName === 'opus' ? 'ogg' : fromName;
	const type = String(file.type || '').toLowerCase();
	const match = Object.entries(RECORDING_TYPES).find(([, mime]) => mime === type);
	return match ? match[0] : 'wav';
}

export function recordingMimeType(ext: string): string {
	return RECORDING_TYPES[ext] || 'application/octet-stream';
}

export function isAcceptedRecording(file: { name?: string; type?: string }): boolean {
	const type = String(file.type || '').toLowerCase();
	const ext = String(file.name || '').split('.').pop()?.toLowerCase() || '';
	return type.startsWith('audio/') || Boolean(RECORDING_TYPES[ext]) || type === 'application/octet-stream';
}
