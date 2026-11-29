import { error, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { getDb } from '#lib/server/db/index';
import { bridgeCommands } from '#lib/server/db/schemas/bridge.schema';
import { R2Service } from '#lib/server/services/r2.service';
import { recordingExtension, recordingMimeType } from '#lib/server/services/bridge.service';

/** Streams a call recording to a signed-in admin, with Range support so the player can seek. */
export const GET: RequestHandler = async ({ params, request, platform, url }) => {
	const db = getDb(platform);
	const [row] = await db
		.select({
			id: bridgeCommands.id,
			phone: bridgeCommands.phone,
			recordingKey: bridgeCommands.recordingKey,
			recordingUrl: bridgeCommands.recordingUrl
		})
		.from(bridgeCommands)
		.where(eq(bridgeCommands.id, params.id))
		.limit(1);

	if (!row) throw error(404, 'Recording not found');

	if (!row.recordingKey) {
		// Recordings uploaded before private storage still live at their old public URL.
		if (row.recordingUrl) throw redirect(302, row.recordingUrl);
		throw error(404, 'Recording not found');
	}

	const bucket = R2Service.getBucket(platform);
	if (!bucket) throw error(503, 'Storage unavailable');

	const hasRange = request.headers.has('range');
	const object = await bucket.get(row.recordingKey, hasRange ? { range: request.headers } : undefined);
	if (!object) throw error(404, 'Recording file missing');

	const ext = recordingExtension({ name: row.recordingKey });
	const headers = new Headers({
		'content-type': object.httpMetadata?.contentType || recordingMimeType(ext),
		'accept-ranges': 'bytes',
		'cache-control': 'private, no-store',
		'x-content-type-options': 'nosniff'
	});
	if (object.httpEtag) headers.set('etag', object.httpEtag);

	if (url.searchParams.get('download') === '1') {
		const safePhone = row.phone.replace(/\D/g, '') || 'call';
		headers.set('content-disposition', `attachment; filename="call_${safePhone}_${row.id}.${ext}"`);
	}

	const range = (object as any).range as { offset?: number; length?: number; suffix?: number } | undefined;
	if (hasRange && range && object.body) {
		const size = object.size as number;
		const offset = range.suffix !== undefined ? size - range.suffix : (range.offset ?? 0);
		const length = range.suffix !== undefined ? range.suffix : (range.length ?? size - offset);
		headers.set('content-range', `bytes ${offset}-${offset + length - 1}/${size}`);
		headers.set('content-length', String(length));
		return new Response(object.body, { status: 206, headers });
	}

	headers.set('content-length', String(object.size));
	return new Response(object.body, { status: 200, headers });
};
