<script lang="ts">
	import { isOnline, timeAgo } from './bridge-feed.svelte';

	let { label, lastSeenAt, tick = 0 }: { label: string; lastSeenAt: number | null; tick?: number } = $props();

	let online = $derived.by(() => {
		void tick;
		return isOnline(lastSeenAt);
	});
</script>

<div
	class="flex items-center gap-2 rounded-xl border px-3 py-2 {online
		? 'border-emerald-200 bg-emerald-50/70'
		: 'border-slate-200 bg-slate-50'}"
>
	<span class="relative flex h-2 w-2 shrink-0">
		{#if online}
			<span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60"></span>
		{/if}
		<span class="relative inline-flex h-2 w-2 rounded-full {online ? 'bg-emerald-500' : 'bg-slate-300'}"></span>
	</span>
	<div class="min-w-0">
		<p class="text-[11px] font-bold text-slate-800">{label}: {online ? 'অনলাইন' : 'অফলাইন'}</p>
		<p class="truncate text-[10px] text-slate-500">শেষ সংযোগ: {#key tick}{timeAgo(lastSeenAt)}{/key}</p>
	</div>
</div>
