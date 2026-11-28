import { json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { authenticateBridgeRequest } from '#lib/server/bridge-auth';
import {
	BRIDGE_COMMAND_STATUSES,
	bridgeCommands,
	type BridgeCommandStatus
} from '#lib/server/db/schemas/bridge.schema';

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
	const statusRaw = String(body.status || '').trim().toUpperCase();

	if (!commandId) {
		return json({ success: false, message: 'Missing commandId' }, { status: 400 });
	}
	if (!(BRIDGE_COMMAND_STATUSES as readonly string[]).includes(statusRaw)) {
		return json({ success: false, message: `Invalid status: ${statusRaw}` }, { status: 400 });
	}

	const updateData: {
		status: BridgeCommandStatus;
		updatedAt: Date;
		audioRoute?: string | null;
		voicePreset?: string | null;
		errorMessage?: string | null;
	} = {
		status: statusRaw as BridgeCommandStatus,
		updatedAt: new Date()
	};

	if (body.audioRoute !== undefined) {
		updateData.audioRoute = body.audioRoute ? String(body.audioRoute) : null;
	}
	if (body.voicePreset !== undefined) {
		updateData.voicePreset = body.voicePreset ? String(body.voicePreset) : null;
	}
	if (body.error !== undefined) {
		updateData.errorMessage = body.error ? String(body.error) : null;
	}

	await auth.db.update(bridgeCommands).set(updateData).where(eq(bridgeCommands.id, commandId));

	return json({ success: true });
};
