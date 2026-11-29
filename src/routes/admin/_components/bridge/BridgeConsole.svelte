<script lang="ts">
	import { onMount } from 'svelte';
	import { Card } from '#lib/components/ui';
	import { Activity, RefreshCw } from 'lucide-svelte';
	import BridgeComposer from './BridgeComposer.svelte';
	import BridgeCommandList from './BridgeCommandList.svelte';
	import BridgeHealthPill from './BridgeHealthPill.svelte';
	import { BridgeFeed } from './bridge-feed.svelte';

	const feed = new BridgeFeed({ limit: 60, stats: true });
	let filter = $state<'ALL' | 'CALL' | 'SMS'>('ALL');
	let refreshing = $state(false);

	let visible = $derived(filter === 'ALL' ? feed.commands : feed.commands.filter((c) => c.type === filter));

	onMount(() => feed.start());

	async function manualRefresh() {
		refreshing = true;
		await feed.refresh();
		refreshing = false;
	}
</script>

<Card class="p-6 space-y-5 bg-white border border-slate-200/90 shadow-2xs rounded-3xl">
	<div class="flex items-center justify-between gap-3 border-b border-slate-100 pb-4">
		<div class="flex items-center gap-3">
			<div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-900 text-white">
				<Activity class="h-5 w-5" />
			</div>
			<div>
				<h3 class="text-base font-bold text-slate-900">লাইভ কনসোল ও কল লগ</h3>
				<p class="text-xs text-slate-500">এখান থেকে টেস্ট কল/SMS দিন, স্ট্যাটাস ও রেকর্ডিং দেখুন</p>
			</div>
		</div>
		<button
			type="button"
			onclick={manualRefresh}
			class="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
			title="রিফ্রেশ"
		>
			<RefreshCw class="h-4 w-4 {refreshing ? 'animate-spin' : ''}" />
		</button>
	</div>

	{#if !feed.loaded}
		<div class="h-24 animate-pulse rounded-2xl bg-slate-100"></div>
	{:else}
		<div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
			<BridgeHealthPill label="Android Bridge App" lastSeenAt={feed.health.appLastSeenAt} tick={feed.tick} />
			<BridgeHealthPill label="PC Call Recorder" lastSeenAt={feed.health.recorderLastSeenAt} tick={feed.tick} />
		</div>

		{#if feed.stats}
			<div class="grid grid-cols-4 gap-2 text-center">
				{#each [{ k: 'আজ কল', v: feed.stats.calls, c: 'text-emerald-700' }, { k: 'আজ SMS', v: feed.stats.sms, c: 'text-sky-700' }, { k: 'অপেক্ষমাণ', v: feed.stats.pending, c: 'text-slate-700' }, { k: 'ব্যর্থ', v: feed.stats.failed, c: 'text-rose-600' }] as s (s.k)}
					<div class="rounded-xl border border-slate-100 bg-slate-50/70 py-2">
						<p class="text-base font-extrabold {s.c}">{s.v}</p>
						<p class="text-[10px] font-semibold text-slate-500">{s.k}</p>
					</div>
				{/each}
			</div>
		{/if}

		{#if !feed.enabled}
			<p class="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
				Bridge বন্ধ আছে বা API Key/Secret সেভ করা হয়নি। উপরে চালু করে সেভ করলে এখান থেকে কল ও SMS পাঠানো যাবে।
			</p>
		{/if}

		<div class="grid grid-cols-1 gap-5 lg:grid-cols-5">
			<div class="lg:col-span-2 rounded-2xl border border-slate-100 bg-slate-50/50 p-4">
				<BridgeComposer defaults={feed.defaults} disabled={!feed.enabled} onCreated={(c) => feed.upsert(c)} />
			</div>

			<div class="lg:col-span-3 space-y-3">
				<div class="flex gap-1.5">
					{#each [{ v: 'ALL', l: 'সব' }, { v: 'CALL', l: 'কল' }, { v: 'SMS', l: 'SMS' }] as f (f.v)}
						<button
							type="button"
							onclick={() => (filter = f.v as typeof filter)}
							class="rounded-full px-3 py-1 text-[11px] font-bold cursor-pointer transition-colors {filter === f.v
								? 'bg-slate-900 text-white'
								: 'bg-slate-100 text-slate-600 hover:bg-slate-200'}"
						>
							{f.l}
						</button>
					{/each}
				</div>
				{#if feed.failed}
					<p class="text-[11px] text-rose-600">লগ আপডেট করা যাচ্ছে না, আবার চেষ্টা করা হবে...</p>
				{/if}
				<div class="max-h-[560px] overflow-y-auto pr-1">
					<BridgeCommandList commands={visible} tick={feed.tick} onChanged={(c) => feed.upsert(c)} />
				</div>
			</div>
		</div>
	{/if}
</Card>
