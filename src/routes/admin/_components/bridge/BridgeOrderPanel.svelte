<script lang="ts">
	import { onMount } from 'svelte';
	import { Card } from '#lib/components/ui';
	import { Smartphone } from 'lucide-svelte';
	import BridgeComposer from './BridgeComposer.svelte';
	import BridgeCommandList from './BridgeCommandList.svelte';
	import { BridgeFeed } from './bridge-feed.svelte';

	interface Props {
		orderId: string;
		orderNumber?: string | number | null;
		customerName?: string;
		customerPhone: string;
		totalPayable?: number;
		storeName?: string;
	}

	let { orderId, orderNumber, customerName = '', customerPhone, totalPayable = 0, storeName = 'Store' }: Props = $props();

	// The parent wraps this panel in {#key orderId}, so the first value is the right one.
	// svelte-ignore state_referenced_locally
	const feed = new BridgeFeed({ orderId, limit: 20 });
	onMount(() => feed.start());

	let templates = $derived.by(() => {
		const name = customerName?.trim() || 'গ্রাহক';
		const ref = orderNumber ? `#${orderNumber}` : '';
		const total = totalPayable > 0 ? ` মোট ${Math.round(totalPayable)} টাকা।` : '';
		return [
			{
				label: 'অর্ডার কনফার্ম',
				text: `প্রিয় ${name}, আপনার অর্ডার ${ref} কনফার্ম করা হয়েছে।${total} ধন্যবাদ - ${storeName}`
			},
			{
				label: 'কল পাইনি',
				text: `প্রিয় ${name}, অর্ডার ${ref} কনফার্ম করতে আপনাকে কল করেছিলাম কিন্তু পাইনি। অনুগ্রহ করে এই নম্বরে কল ব্যাক করুন। - ${storeName}`
			},
			{
				label: 'কুরিয়ারে পাঠানো',
				text: `প্রিয় ${name}, আপনার অর্ডার ${ref} কুরিয়ারে পাঠানো হয়েছে, শীঘ্রই পৌঁছে যাবে। - ${storeName}`
			}
		];
	});
</script>

{#if feed.loaded && feed.enabled}
	<Card class="p-4 space-y-4 bg-white/90 shadow-xs border-slate-200/90">
		<div class="flex items-center gap-2">
			<div class="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white">
				<Smartphone class="h-4 w-4" />
			</div>
			<div>
				<h4 class="text-sm font-bold text-slate-900">SIM কল ও SMS</h4>
				<p class="text-[10.5px] text-slate-500">Bridge ফোন থেকে <span class="font-mono">{customerPhone || '—'}</span></p>
			</div>
		</div>

		<BridgeComposer
			phone={customerPhone}
			lockPhone
			{orderId}
			defaults={feed.defaults}
			{templates}
			onCreated={(c) => feed.upsert(c)}
		/>

		{#if feed.commands.length > 0}
			<div class="border-t border-slate-100 pt-3">
				<p class="mb-2 text-[11px] font-bold text-slate-500">এই অর্ডারের কল/SMS</p>
				<BridgeCommandList commands={feed.commands} tick={feed.tick} onChanged={(c) => feed.upsert(c)} />
			</div>
		{/if}
	</Card>
{/if}
