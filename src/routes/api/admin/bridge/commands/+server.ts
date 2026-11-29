import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getBridgeConfig } from '#lib/server/bridge-auth';
import { BridgeService, BridgeValidationError, toCommandView } from '#lib/server/services/bridge.service';

/** Command feed for the admin panel (settings console and order pages). */
export const GET: RequestHandler = async ({ url, platform }) => {
	try {
		const { db, config } = await getBridgeConfig(platform);
		await BridgeService.expireStale(db);

		const [rows, stats] = await Promise.all([
			BridgeService.listCommands(db, {
				orderId: url.searchParams.get('orderId'),
				type: url.searchParams.get('type'),
				phone: url.searchParams.get('phone'),
				limit: Number(url.searchParams.get('limit') || 50)
			}),
			url.searchParams.get('stats') === '1' ? BridgeService.getTodayStats(db) : Promise.resolve(null)
		]);

		return json({
			success: true,
			enabled: config.enabled && Boolean(config.apiKey && config.apiSecret),
			defaults: { simSlot: config.defaultSimSlot, voicePreset: config.defaultVoicePreset },
			health: { appLastSeenAt: config.appLastSeenAt || null, recorderLastSeenAt: config.recorderLastSeenAt || null },
			stats,
			commands: rows.map(toCommandView)
		});
	} catch (err) {
		console.error('Bridge command list failed:', err);
		return json({ success: false, message: 'Bridge লগ লোড করা যায়নি' }, { status: 500 });
	}
};

export const POST: RequestHandler = async ({ request, platform, locals }) => {
	let body: Record<string, unknown>;
	try {
		body = (await request.json()) as Record<string, unknown>;
	} catch {
		return json({ success: false, message: 'অনুরোধটি সঠিক নয়' }, { status: 400 });
	}

	try {
		const { db, config } = await getBridgeConfig(platform);
		if (!config.enabled || !config.apiKey || !config.apiSecret) {
			return json(
				{ success: false, message: 'Call & SMS Bridge চালু নেই। Settings থেকে চালু করুন।' },
				{ status: 409 }
			);
		}

		const row = await BridgeService.createCommand(
			db,
			{
				type: String(body.type || ''),
				phone: String(body.phone || ''),
				message: body.message === undefined ? null : String(body.message),
				simSlot: body.simSlot === undefined || body.simSlot === null ? null : Number(body.simSlot),
				voicePreset: body.voicePreset ? String(body.voicePreset) : null,
				orderId: body.orderId ? String(body.orderId) : null,
				createdBy: locals.admin?.name || locals.admin?.username || null
			},
			{ simSlot: config.defaultSimSlot, voicePreset: config.defaultVoicePreset }
		);

		return json({ success: true, command: toCommandView(row) }, { status: 201 });
	} catch (err) {
		if (err instanceof BridgeValidationError) {
			return json({ success: false, message: err.message }, { status: 400 });
		}
		console.error('Bridge command create failed:', err);
		return json({ success: false, message: 'কমান্ড তৈরি করা যায়নি' }, { status: 500 });
	}
};
