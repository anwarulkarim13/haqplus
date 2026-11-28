import { json } from '@sveltejs/kit';
import { asc, eq, inArray } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { authenticateBridgeRequest } from '#lib/server/bridge-auth';
import { bridgeCommands } from '#lib/server/db/schemas/bridge.schema';

export const GET: RequestHandler = async ({ request, platform }) => {
	const auth = await authenticateBridgeRequest(request, platform, '');
	if (!auth.ok) {
		return json({ success: false, message: auth.message }, { status: auth.status });
	}

	const pending = await auth.db
		.select()
		.from(bridgeCommands)
		.where(eq(bridgeCommands.status, 'PENDING'))
		.orderBy(asc(bridgeCommands.createdAt))
		.limit(20);

	if (pending.length > 0) {
		const ids = pending.map((c) => c.id);
		await auth.db
			.update(bridgeCommands)
			.set({ status: 'DISPATCHED', updatedAt: new Date() })
			.where(inArray(bridgeCommands.id, ids));
	}

	return json({
		success: true,
		commands: pending.map((cmd) => ({
			id: cmd.id,
			type: cmd.type,
			phone: cmd.phone,
			...(cmd.message ? { message: cmd.message } : {}),
			simSlot: cmd.simSlot,
			...(cmd.voicePreset ? { voicePreset: cmd.voicePreset } : {})
		}))
	});
};
