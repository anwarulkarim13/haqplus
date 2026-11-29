import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { authenticateBridgeRequest } from '#lib/server/bridge-auth';
import { BRIDGE_COMMAND_STATUSES, type BridgeCommandStatus } from '#lib/server/db/schemas/bridge.schema';
import { BridgeService } from '#lib/server/services/bridge.service';

export const POST: RequestHandler = async ({ request, platform }) => {
	const rawBody = await request.text();
	const auth = await authenticateBridgeRequest(request, platform, rawBody);
	if (!auth.ok) {
		return json({ success: false, message: auth.message }, { status: auth.status });
	}

	let body: Record<string, unknown>;
	try {
		body = rawBody ? JSON.parse(rawBody) : {};
	} catch {
		return json({ success: false, message: 'Invalid JSON body' }, { status: 400 });
	}

	const commandId = String(body.commandId || '').trim();
	const status = String(body.status || '').trim().toUpperCase();

	if (!commandId) {
		return json({ success: false, message: 'Missing commandId' }, { status: 400 });
	}
	if (!(BRIDGE_COMMAND_STATUSES as readonly string[]).includes(status) || status === 'PENDING') {
		return json({ success: false, message: `Invalid status: ${status}` }, { status: 400 });
	}

	const result = await BridgeService.applyStatusReport(auth.db, commandId, {
		status: status as BridgeCommandStatus,
		audioRoute: body.audioRoute === undefined ? undefined : (body.audioRoute as string | null),
		voicePreset: body.voicePreset === undefined ? undefined : (body.voicePreset as string | null),
		error: body.error === undefined ? undefined : (body.error as string | null)
	});

	// Unknown ids (e.g. a command from another website profile) are acknowledged so the app does not retry.
	return json({ success: true, found: result.found, applied: result.applied });
};
