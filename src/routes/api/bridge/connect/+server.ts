import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { authenticateBridgeRequest } from '#lib/server/bridge-auth';

export const POST: RequestHandler = async ({ request, platform }) => {
	const rawBody = await request.text();
	const auth = await authenticateBridgeRequest(request, platform, rawBody);

	if (!auth.ok) {
		return json({ success: false, message: auth.message }, { status: auth.status });
	}

	return json({
		success: true,
		siteName: auth.config.siteName,
		message: 'Bridge verified and connected'
	});
};
