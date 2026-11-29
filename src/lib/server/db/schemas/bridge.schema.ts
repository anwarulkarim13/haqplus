import { sqliteTable, text, integer, real, index } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const BRIDGE_COMMAND_TYPES = ['CALL', 'SMS'] as const;
export type BridgeCommandType = (typeof BRIDGE_COMMAND_TYPES)[number];

export const BRIDGE_COMMAND_STATUSES = [
	'PENDING',
	'DISPATCHED',
	'DIALING',
	'RINGING',
	'IN_CALL',
	'ENDED',
	'QUEUED',
	'SENT',
	'DELIVERED',
	'FAILED'
] as const;
export type BridgeCommandStatus = (typeof BRIDGE_COMMAND_STATUSES)[number];

export const bridgeCommands = sqliteTable(
	'bridge_commands',
	{
		id: text('id').primaryKey(),
		orderId: text('order_id'),
		type: text('type', { enum: BRIDGE_COMMAND_TYPES }).notNull(),
		phone: text('phone').notNull(),
		message: text('message'),
		simSlot: integer('sim_slot').notNull().default(0),
		voicePreset: text('voice_preset'),
		status: text('status', { enum: BRIDGE_COMMAND_STATUSES }).notNull().default('PENDING'),
		audioRoute: text('audio_route'),
		recordingUrl: text('recording_url'),
		/** Private R2 object key. Played back only through /api/admin/bridge/recordings/[id]. */
		recordingKey: text('recording_key'),
		durationSec: real('duration_sec'),
		errorMessage: text('error_message'),
		/** Admin who queued the command. */
		createdBy: text('created_by'),
		createdAt: integer('created_at', { mode: 'timestamp_ms' })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.notNull(),
		updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.$onUpdate(() => new Date())
			.notNull()
	},
	(table) => [
		index('bridge_commands_status_created_idx').on(table.status, table.createdAt),
		index('bridge_commands_order_idx').on(table.orderId),
		index('bridge_commands_type_status_idx').on(table.type, table.status, table.updatedAt)
	]
);

export type BridgeCommand = typeof bridgeCommands.$inferSelect;
export type NewBridgeCommand = typeof bridgeCommands.$inferInsert;
