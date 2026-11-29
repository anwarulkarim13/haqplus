import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { authenticateBridgeRequest, runInBackground } from '#lib/server/bridge-auth';
import { BridgeService } from '#lib/server/services/bridge.service';

export const GET: RequestHandler = async ({ request, platform }) => {
	const auth = await authenticateBridgeRequest(request, platform, '');
	if (!auth.ok) {
		return json({ success: false, message: auth.message }, { status: auth.status });
	}

	await runInBackground(platform, BridgeService.touchHeartbeat(auth.db, 'appLastSeenAt', auth.config.appLastSeenAt));

	const claimed = await BridgeService.dispatchPending(auth.db);

	return json({
		success: true,
		commands: claimed.map((cmd) => ({
			id: cmd.id,
			type: cmd.type,
			phone: cmd.phone,
			...(cmd.message ? { message: cmd.message } : {}),
			simSlot: cmd.simSlot,
			...(cmd.voicePreset ? { voicePreset: cmd.voicePreset } : {})
		}))
	});
};
