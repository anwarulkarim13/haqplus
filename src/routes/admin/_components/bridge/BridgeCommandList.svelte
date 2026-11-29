<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { confirmModal } from '#lib/stores/confirm.svelte';
	import { Download, MessageSquareText, PhoneCall, RotateCcw, XCircle } from 'lucide-svelte';
	import BridgeStatusBadge from './BridgeStatusBadge.svelte';
	import {
		formatDuration,
		isTerminalStatus,
		timeAgo,
		updateBridgeCommand,
		type BridgeCommandView
	} from './bridge-feed.svelte';

	interface Props {
		commands: BridgeCommandView[];
		/** Re-read every few seconds so relative times refresh. */
		tick?: number;
		emptyText?: string;
		onChanged?: (command: BridgeCommandView) => void;
	}

	let { commands, tick = 0, emptyText = 'এখনো কোনো কল বা SMS নেই', onChanged }: Props = $props();

	let busyId = $state<string | null>(null);

	async function act(cmd: BridgeCommandView, action: 'cancel' | 'retry') {
		if (action === 'cancel') {
			const ok = await confirmModal({
				title: cmd.status === 'PENDING' ? 'কমান্ড বাতিল করবেন?' : 'কমান্ড বন্ধ করবেন?',
				message:
					cmd.status === 'PENDING'
						? `${cmd.phone} নম্বরের ${cmd.type === 'CALL' ? 'কল' : 'SMS'} আর পাঠানো হবে না।`
						: 'ফোন থেকে আপডেট আসছে না এমন কমান্ড বন্ধ করলে পরের কলগুলো কিউ থেকে বের হতে পারবে। চলমান কলটি ফোনেই কাটতে হবে।',
				confirmText: 'হ্যাঁ, বন্ধ করুন',
				variant: 'warning'
			});
			if (!ok) return;
		}
		busyId = cmd.id;
		const res = await updateBridgeCommand(cmd.id, action);
		busyId = null;
		if (!res.ok) {
			toast.error(res.message);
			return;
		}
		toast.success(action === 'cancel' ? 'কমান্ড বন্ধ করা হয়েছে' : 'আবার কিউতে দেওয়া হয়েছে');
		onChanged?.(res.command);
	}

	function simLabel(slot: number) {
		return slot === 1 ? 'SIM 2' : 'SIM 1';
	}
</script>

{#if commands.length === 0}
	<p class="rounded-xl border border-dashed border-slate-200 py-6 text-center text-xs text-slate-400">{emptyText}</p>
{:else}
	<ul class="divide-y divide-slate-100">
		{#each commands as cmd (cmd.id)}
			<li class="py-3 first:pt-0 last:pb-0">
				<div class="flex items-start gap-2.5">
					<div
						class="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg {cmd.type === 'CALL'
							? 'bg-emerald-50 text-emerald-600'
							: 'bg-sky-50 text-sky-600'}"
					>
						{#if cmd.type === 'CALL'}
							<PhoneCall class="h-4 w-4" />
						{:else}
							<MessageSquareText class="h-4 w-4" />
						{/if}
					</div>

					<div class="min-w-0 flex-1 space-y-1">
						<div class="flex flex-wrap items-center gap-x-2 gap-y-1">
							<span class="font-mono text-xs font-bold text-slate-800">{cmd.phone}</span>
							<BridgeStatusBadge status={cmd.status} />
							{#if cmd.durationSec}
								<span class="text-[10.5px] font-semibold text-slate-500">⏱ {formatDuration(cmd.durationSec)}</span>
							{/if}
						</div>

						<p class="text-[10.5px] text-slate-400">
							{#key tick}{timeAgo(cmd.createdAt)}{/key} · {simLabel(cmd.simSlot)}
							{#if cmd.type === 'CALL' && cmd.voicePreset}· {cmd.voicePreset}{/if}
							{#if cmd.createdBy}· {cmd.createdBy}{/if}
						</p>

						{#if cmd.message}
							<p class="line-clamp-2 text-[11px] leading-relaxed text-slate-600">{cmd.message}</p>
						{/if}
						{#if cmd.error}
							<p class="text-[11px] font-medium text-rose-600">{cmd.error}</p>
						{/if}

						{#if cmd.recordingUrl}
							<div class="flex items-center gap-1.5 pt-1">
								<audio controls preload="none" src={cmd.recordingUrl} class="h-8 w-full max-w-xs"></audio>
								<a
									href="{cmd.recordingUrl}?download=1"
									class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50"
									title="রেকর্ডিং ডাউনলোড"
								>
									<Download class="h-3.5 w-3.5" />
								</a>
							</div>
						{/if}
					</div>

					<div class="flex shrink-0 items-center gap-1">
						{#if !isTerminalStatus(cmd.status)}
							<button
								type="button"
								disabled={busyId === cmd.id}
								onclick={() => act(cmd, 'cancel')}
								class="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40 cursor-pointer"
								title={cmd.status === 'PENDING' ? 'বাতিল করুন' : 'বন্ধ করুন'}
							>
								<XCircle class="h-4 w-4" />
							</button>
						{:else if cmd.status === 'FAILED' || cmd.type === 'CALL'}
							<button
								type="button"
								disabled={busyId === cmd.id}
								onclick={() => act(cmd, 'retry')}
								class="rounded-lg p-1.5 text-slate-400 hover:bg-emerald-50 hover:text-emerald-600 disabled:opacity-40 cursor-pointer"
								title={cmd.type === 'CALL' ? 'আবার কল দিন' : 'আবার পাঠান'}
							>
								<RotateCcw class="h-4 w-4" />
							</button>
						{/if}
					</div>
				</div>
			</li>
		{/each}
	</ul>
{/if}
