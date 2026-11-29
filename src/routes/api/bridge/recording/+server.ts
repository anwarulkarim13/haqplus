import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { authenticateBridgeRequest } from '#lib/server/bridge-auth';
import { BridgeService, MAX_RECORDING_BYTES, isAcceptedRecording } from '#lib/server/services/bridge.service';

export const POST: RequestHandler = async ({ request, platform }) => {
	const declaredLength = Number(request.headers.get('content-length') || 0);
	if (declaredLength > MAX_RECORDING_BYTES + 1024 * 1024) {
		return json(
			{ success: false, message: `Recording too large (max ${Math.round(MAX_RECORDING_BYTES / 1048576)} MB)` },
			{ status: 413 }
		);
	}

	let formData: FormData;
	try {
		formData = await request.formData();
	} catch {
		return json({ success: false, message: 'Invalid multipart form data' }, { status: 400 });
	}

	const audio = formData.get('audio');
	const commandId = String(formData.get('commandId') || '').trim();
	const voicePreset = String(formData.get('voicePreset') || '').trim();
	const durationSecRaw = Number(formData.get('durationSec') || 0);
	const durationSec = Number.isFinite(durationSecRaw) ? durationSecRaw : 0;

	const auth = await authenticateBridgeRequest(request, platform, commandId);
	if (!auth.ok) {
		return json({ success: false, message: auth.message }, { status: auth.status });
	}

	if (!(audio instanceof File) || audio.size === 0 || !commandId) {
		return json({ success: false, message: 'Missing audio or commandId' }, { status: 400 });
	}
	if (audio.size > MAX_RECORDING_BYTES) {
		return json({ success: false, message: 'Recording too large' }, { status: 413 });
	}
	if (!isAcceptedRecording(audio)) {
		return json({ success: false, message: 'Unsupported audio type' }, { status: 415 });
	}

	try {
		const stored = await BridgeService.storeRecording(auth.db, platform, {
			commandId,
			file: audio,
			durationSec,
			voicePreset
		});
		if (!stored.found) {
			return json({ success: false, message: 'Unknown commandId' }, { status: 404 });
		}
	} catch (err) {
		console.error('Bridge recording upload failed:', err);
		return json({ success: false, message: 'Recording storage failed' }, { status: 500 });
	}

	return json(
		{ success: true, recordingUrl: `/api/admin/bridge/recordings/${commandId}` },
		{ status: 201 }
	);
};
