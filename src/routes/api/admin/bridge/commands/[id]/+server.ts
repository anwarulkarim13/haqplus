import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getBridgeConfig } from '#lib/server/bridge-auth';
import { BridgeService, BridgeValidationError, toCommandView } from '#lib/server/services/bridge.service';

/** { action: 'cancel' } closes a queued or stuck command; { action: 'retry' } queues a copy. */
export const PATCH: RequestHandler = async ({ params, request, platform, locals }) => {
	let action = '';
	try {
		action = String(((await request.json()) as { action?: string }).action || '');
	} catch {
		return json({ success: false, message: 'অনুরোধটি সঠিক নয়' }, { status: 400 });
	}

	try {
		const { db, config } = await getBridgeConfig(platform);

		if (action === 'cancel') {
			const row = await BridgeService.closeCommand(db, params.id);
			if (!row) return json({ success: false, message: 'কমান্ড পাওয়া যায়নি' }, { status: 404 });
			return json({ success: true, command: toCommandView(row) });
		}

		if (action === 'retry') {
			if (!config.enabled || !config.apiKey || !config.apiSecret) {
				return json({ success: false, message: 'Call & SMS Bridge চালু নেই' }, { status: 409 });
			}
			const row = await BridgeService.retryCommand(
				db,
				params.id,
				locals.admin?.name || locals.admin?.username || null,
				{ simSlot: config.defaultSimSlot, voicePreset: config.defaultVoicePreset }
			);
			if (!row) return json({ success: false, message: 'কমান্ড পাওয়া যায়নি' }, { status: 404 });
			return json({ success: true, command: toCommandView(row) }, { status: 201 });
		}

		return json({ success: false, message: 'অজানা অ্যাকশন' }, { status: 400 });
	} catch (err) {
		if (err instanceof BridgeValidationError) {
			return json({ success: false, message: err.message }, { status: 400 });
		}
		console.error('Bridge command update failed:', err);
		return json({ success: false, message: 'আপডেট করা যায়নি' }, { status: 500 });
	}
};
