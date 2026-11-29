<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { Button, Input, Textarea } from '#lib/components/ui';
	import { MessageSquareText, PhoneCall, Send } from 'lucide-svelte';
	import { BRIDGE_SMS_MAX_LENGTH, BRIDGE_VOICE_PRESETS, countSmsParts } from '#lib/constants/bridge';
	import { createBridgeCommand, type BridgeCommandView, type BridgeDefaults } from './bridge-feed.svelte';

	interface Template {
		label: string;
		text: string;
	}

	interface Props {
		phone?: string;
		/** Hides the phone field when the number comes from the page (e.g. an order). */
		lockPhone?: boolean;
		orderId?: string | null;
		defaults: BridgeDefaults;
		templates?: Template[];
		disabled?: boolean;
		onCreated?: (command: BridgeCommandView) => void;
	}

	let {
		phone = '',
		lockPhone = false,
		orderId = null,
		defaults,
		templates = [],
		disabled = false,
		onCreated
	}: Props = $props();

	let mode = $state<'CALL' | 'SMS'>('CALL');
	let manualPhone = $state('');
	let message = $state('');
	let simSlot = $state<number | null>(null);
	let voicePreset = $state<string | null>(null);
	let sending = $state(false);

	let targetPhone = $derived(lockPhone ? phone : manualPhone);
	let effectiveSim = $derived(simSlot ?? defaults.simSlot);
	let effectiveVoice = $derived(voicePreset ?? defaults.voicePreset);
	let sms = $derived(countSmsParts(message));
	let canSend = $derived(
		!disabled && !sending && targetPhone.replace(/\D/g, '').length >= 6 && (mode === 'CALL' || message.trim().length > 0)
	);

	$effect(() => {
		if (!lockPhone && phone && !manualPhone) manualPhone = phone;
	});

	async function submit() {
		if (!canSend) return;
		sending = true;
		const res = await createBridgeCommand({
			type: mode,
			phone: targetPhone,
			simSlot: effectiveSim,
			orderId,
			...(mode === 'CALL' ? { voicePreset: effectiveVoice } : { message: message.trim() })
		});
		sending = false;
		if (!res.ok) {
			toast.error(res.message);
			return;
		}
		toast.success(
			mode === 'CALL'
				? `${res.command.phone} নম্বরে কল কিউতে দেওয়া হয়েছে — ফোন কয়েক সেকেন্ডের মধ্যে ডায়াল করবে`
				: `${res.command.phone} নম্বরে SMS কিউতে দেওয়া হয়েছে`
		);
		if (mode === 'SMS') message = '';
		onCreated?.(res.command);
	}

	const selectClass =
		'h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/20 focus-visible:border-emerald-500';
</script>

<div class="space-y-3">
	<div class="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1" role="tablist">
		<button
			type="button"
			role="tab"
			aria-selected={mode === 'CALL'}
			onclick={() => (mode = 'CALL')}
			class="flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition-colors cursor-pointer {mode === 'CALL'
				? 'bg-white text-emerald-700 shadow-2xs'
				: 'text-slate-500 hover:text-slate-800'}"
		>
			<PhoneCall class="h-3.5 w-3.5" /> কল
		</button>
		<button
			type="button"
			role="tab"
			aria-selected={mode === 'SMS'}
			onclick={() => (mode = 'SMS')}
			class="flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition-colors cursor-pointer {mode === 'SMS'
				? 'bg-white text-sky-700 shadow-2xs'
				: 'text-slate-500 hover:text-slate-800'}"
		>
			<MessageSquareText class="h-3.5 w-3.5" /> SMS
		</button>
	</div>

	{#if !lockPhone}
		<div class="space-y-1">
			<label class="text-[11px] font-bold text-slate-600" for="bridge-phone">মোবাইল নম্বর</label>
			<Input
				id="bridge-phone"
				type="tel"
				bind:value={manualPhone}
				placeholder="01XXXXXXXXX"
				class="h-9 font-mono text-xs"
				onkeydown={(e: KeyboardEvent) => e.key === 'Enter' && mode === 'CALL' && submit()}
			/>
		</div>
	{/if}

	<div class="grid gap-2 {mode === 'CALL' ? 'grid-cols-2' : 'grid-cols-1'}">
		<div class="space-y-1">
			<label class="text-[11px] font-bold text-slate-600" for="bridge-sim">SIM</label>
			<select id="bridge-sim" class={selectClass} value={effectiveSim} onchange={(e) => (simSlot = Number(e.currentTarget.value))}>
				<option value={0}>SIM 1</option>
				<option value={1}>SIM 2</option>
			</select>
		</div>
		{#if mode === 'CALL'}
			<div class="space-y-1">
				<label class="text-[11px] font-bold text-slate-600" for="bridge-voice">Voice</label>
				<select id="bridge-voice" class={selectClass} value={effectiveVoice} onchange={(e) => (voicePreset = e.currentTarget.value)}>
					{#each BRIDGE_VOICE_PRESETS as preset (preset)}
						<option value={preset}>{preset}</option>
					{/each}
				</select>
			</div>
		{/if}
	</div>

	{#if mode === 'SMS'}
		{#if templates.length > 0}
			<div class="flex flex-wrap gap-1.5">
				{#each templates as t (t.label)}
					<button
						type="button"
						onclick={() => (message = t.text)}
						class="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[10.5px] font-semibold text-slate-600 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 cursor-pointer transition-colors"
					>
						{t.label}
					</button>
				{/each}
			</div>
		{/if}
		<div class="space-y-1">
			<Textarea
				bind:value={message}
				rows={4}
				maxlength={BRIDGE_SMS_MAX_LENGTH}
				placeholder="বাংলা বা ইংরেজিতে মেসেজ লিখুন..."
				class="text-xs leading-relaxed min-h-[84px]"
			/>
			<div class="flex justify-between text-[10.5px] text-slate-400">
				<span>{sms.unicode ? 'বাংলা (Unicode)' : 'GSM'}</span>
				<span class={sms.parts > 3 ? 'text-amber-600 font-bold' : ''}>
					{sms.chars} অক্ষর · {sms.parts} SMS
				</span>
			</div>
		</div>
	{/if}

	<Button
		type="button"
		disabled={!canSend}
		loading={sending}
		onclick={submit}
		class="w-full gap-2 font-bold text-white {mode === 'CALL'
			? 'bg-emerald-600 hover:bg-emerald-700'
			: 'bg-sky-600 hover:bg-sky-700'}"
	>
		{#if mode === 'CALL'}
			<PhoneCall class="h-4 w-4" />
			<span>{sending ? 'পাঠানো হচ্ছে...' : 'SIM দিয়ে কল দিন'}</span>
		{:else}
			<Send class="h-4 w-4" />
			<span>{sending ? 'পাঠানো হচ্ছে...' : 'SMS পাঠান'}</span>
		{/if}
	</Button>
</div>
