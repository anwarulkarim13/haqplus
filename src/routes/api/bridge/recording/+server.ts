import { json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { authenticateBridgeRequest } from '#lib/server/bridge-auth';
import { bridgeCommands } from '#lib/server/db/schemas/bridge.schema';
import { R2Service } from '#lib/server/services/r2.service';

export const POST: RequestHandler = async ({ request, platform }) => {
	let formData: FormData;
	try {
		formData = await request.formData();
	} catch {
		return json({ success: false, message: 'Invalid multipart form data' }, { status: 400 });
	}

	const audioFile = formData.get('audio') as File | null;
	const commandId = String(formData.get('commandId') || '').trim();
	const phone = String(formData.get('phone') || '').trim();
	const voicePreset = String(formData.get('voicePreset') || '').trim();
	const durationSecRaw = Number(formData.get('durationSec') || 0);
	const durationSec = Number.isFinite(durationSecRaw) ? durationSecRaw : 0;

	const auth = await authenticateBridgeRequest(request, platform, commandId);
	if (!auth.ok) {
		return json({ success: false, message: auth.message }, { status: auth.status });
	}

	if (!audioFile || !commandId) {
		return json({ success: false, message: 'Missing audio or commandId' }, { status: 400 });
	}

	const safePhone = phone.replace(/\D/g, '') || 'unknown';
	const safeCmdId = commandId.replace(/[^a-zA-Z0-9_-]/g, '') || 'cmd';
	const filename = `${Date.now()}_${safePhone}_${safeCmdId}.wav`;

	const bytes = await audioFile.arrayBuffer();
	const uploaded = await R2Service.uploadBuffer(bytes, {
		platform,
		folder: 'recordings',
		filename,
		mimeType: audioFile.type || 'audio/wav'
	});

	await auth.db
		.update(bridgeCommands)
		.set({
			recordingUrl: uploaded.url,
			durationSec,
			...(voicePreset ? { voicePreset } : {}),
			updatedAt: new Date()
		})
		.where(eq(bridgeCommands.id, commandId));

	return json({ success: true, recordingUrl: uploaded.url }, { status: 201 });
};
