<script lang="ts">
	import { BRIDGE_STATUS_META } from '#lib/constants/bridge';

	let { status }: { status: string } = $props();

	const TONES = {
		slate: 'bg-slate-100 text-slate-600 border-slate-200',
		amber: 'bg-amber-50 text-amber-700 border-amber-200',
		sky: 'bg-sky-50 text-sky-700 border-sky-200',
		emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200',
		rose: 'bg-rose-50 text-rose-700 border-rose-200'
	} as const;

	let meta = $derived(BRIDGE_STATUS_META[status] ?? { label: status, tone: 'slate' as const });
	let live = $derived(['DIALING', 'RINGING', 'IN_CALL', 'DISPATCHED'].includes(status));
</script>

<span
	class="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold whitespace-nowrap {TONES[meta.tone]}"
	title={status}
>
	{#if live}
		<span class="relative flex h-1.5 w-1.5">
			<span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-60"></span>
			<span class="relative inline-flex h-1.5 w-1.5 rounded-full bg-current"></span>
		</span>
	{/if}
	{meta.label}
</span>
