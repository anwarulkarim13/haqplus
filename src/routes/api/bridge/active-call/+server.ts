import { json } from '@sveltejs/kit';
import { and, desc, eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { authenticateBridgeRequest } from '#lib/server/bridge-auth';
import { bridgeCommands } from '#lib/server/db/schemas/bridge.schema';

export const GET: RequestHandler = async ({ request, platform }) => {
	const auth = await authenticateBridgeRequest(request, platform, '');
	if (!auth.ok) {
		return json({ success: false, message: auth.message }, { status: auth.status });
	}

	const [active] = await auth.db
		.select()
		.from(bridgeCommands)
		.where(and(eq(bridgeCommands.type, 'CALL'), eq(bridgeCommands.status, 'IN_CALL')))
		.orderBy(desc(bridgeCommands.updatedAt))
		.limit(1);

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
