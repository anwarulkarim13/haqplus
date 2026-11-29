import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { authenticateBridgeRequest, runInBackground } from '#lib/server/bridge-auth';
import { BridgeService } from '#lib/server/services/bridge.service';

export const GET: RequestHandler = async ({ request, platform }) => {
	const auth = await authenticateBridgeRequest(request, platform, '');
	if (!auth.ok) {
		return json({ success: false, message: auth.message }, { status: auth.status });
	}

	await runInBackground(
		platform,
		BridgeService.touchHeartbeat(auth.db, 'recorderLastSeenAt', auth.config.recorderLastSeenAt)
	);

	const active = await BridgeService.getActiveCall(auth.db);

	return json({
		success: true,
		activeCall: active
			? {
					commandId: active.id,
					phone: active.phone,
					status: active.status,
					voicePreset: active.voicePreset ?? null
				}
			: null
	});
};
