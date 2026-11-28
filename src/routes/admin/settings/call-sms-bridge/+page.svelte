<script lang="ts">
	import { page } from '$app/state';
	import { submitAction } from '#lib/client/submit-action';
	import { toast } from 'svelte-sonner';
	import {
		Alert,
		AlertDescription,
		Badge,
		Button,
		Card,
		Input,
		Switch
	} from '#lib/components/ui';
	import {
		ArrowLeft,
		Check,
		CheckCircle2,
		Copy,
		Eye,
		EyeOff,
		KeyRound,
		PhoneCall,
		RefreshCw,
		ShieldCheck,
		Smartphone
	} from 'lucide-svelte';

	let { data } = $props();
	const saved = data.settings ?? {};

	let enabled = $state(Boolean(saved.enabled ?? false));
	let siteName = $state(String(saved.siteName ?? 'Main Store'));
	let apiKey = $state(String(saved.apiKey ?? ''));
	let apiSecret = $state(String(saved.apiSecret ?? ''));
	let defaultSimSlot = $state(Number(saved.defaultSimSlot ?? 0));
	let defaultVoicePreset = $state(String(saved.defaultVoicePreset ?? 'Normal'));

	let showSecret = $state(false);
	let isSaving = $state(false);
	let isSaved = $state(false);
	let saveMessage = $state('Call & SMS Bridge Settings Saved!');

	let bridgeBaseUrl = $derived(page.url.origin);
	let hasCredentials = $derived(apiKey.trim().length > 0 && apiSecret.trim().length > 0);

	function randomHex(bytes: number): string {
		const arr = new Uint8Array(bytes);
		crypto.getRandomValues(arr);
		return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
	}

	function generateCredentials() {
		apiKey = `brg_live_${randomHex(10)}`;
		apiSecret = randomHex(24);
		showSecret = true;
		toast.success('নতুন API Key ও Secret জেনারেট হয়েছে — Save Settings এ ক্লিক করুন');
	}

	async function copyText(value: string, label: string) {
		if (!value) {
			toast.error(`${label} খালি আছে`);
			return;
		}
		try {
			await navigator.clipboard.writeText(value);
			toast.success(`${label} কপি হয়েছে`);
		} catch {
			toast.error('কপি করা যায়নি');
		}
	}

	async function triggerSave(msg = 'Call & SMS Bridge Settings Saved!') {
		if (isSaving) return;
		if (enabled && (!apiKey.trim() || !apiSecret.trim())) {
			toast.error('Bridge চালু করতে API Key এবং API Secret দিন');
			return;
		}
		isSaving = true;
		const fd = new FormData();
		fd.append(
			'settings',
			JSON.stringify({
				enabled,
				siteName: siteName.trim() || 'Main Store',
				apiKey: apiKey.trim(),
				apiSecret: apiSecret.trim(),
				defaultSimSlot: Number(defaultSimSlot) === 1 ? 1 : 0,
				defaultVoicePreset: defaultVoicePreset.trim() || 'Normal'
			})
		);
		const res = await submitAction('?/save', fd);
		isSaving = false;
		if (!res.ok) {
			toast.error(res.message || 'সংরক্ষণ ব্যর্থ হয়েছে');
			return;
		}
		isSaved = true;
		saveMessage = msg;
		toast.success('Bridge সেটিংস সংরক্ষিত হয়েছে');
		setTimeout(() => (isSaved = false), 3000);
	}
</script>

<svelte:head>
	<title>Call & SMS Bridge Settings | Admin</title>
</svelte:head>

<div class="space-y-6 max-w-2xl mx-auto p-4 sm:p-6">
	{#if isSaved}
		<div class="fixed bottom-6 right-6 z-50 bg-emerald-600 text-white px-5 py-3 rounded-2xl shadow-xl flex items-center gap-2.5 text-xs font-bold animate-in fade-in slide-in-from-bottom-4">
			<CheckCircle2 class="w-4 h-4" />
			<span>{saveMessage}</span>
		</div>
	{/if}

	<div class="flex items-center justify-between gap-4 pb-2">
		<a href="/admin/settings">
			<Button variant="outline" size="sm" class="gap-2">
				<ArrowLeft class="w-4 h-4" />
				<span>Back to Settings</span>
			</Button>
		</a>

		<Button
			type="button"
			disabled={isSaving}
			onclick={() => triggerSave()}
			class="gap-1.5 bg-[#10b981] hover:bg-[#059669] text-white font-bold"
		>
			<Check class="w-4 h-4" />
			<span>{isSaving ? 'Saving...' : 'Save Settings'}</span>
		</Button>
	</div>

	<Card class="p-6 space-y-6 bg-white border border-slate-200/90 shadow-2xs rounded-3xl">
		<div class="flex items-start justify-between gap-3 pb-4 border-b border-slate-100">
			<div class="flex items-center gap-3">
				<div class="w-10 h-10 rounded-full bg-[#10b981] flex items-center justify-center text-white shrink-0">
					<Smartphone class="w-5 h-5" />
				</div>
				<div>
					<h3 class="text-base font-bold text-slate-900">Call & SMS Bridge কনফিগারেশন</h3>
					<p class="text-xs text-slate-500">
						Android Bridge App ও PC Bluetooth Call Recorder যুক্ত করার সেটআপ (Protocol v2.4)
					</p>
				</div>
			</div>
			<Badge variant={enabled && hasCredentials ? 'default' : 'secondary'} class="shrink-0">
				{enabled && hasCredentials ? 'Active' : 'Inactive'}
			</Badge>
		</div>

		<div class="space-y-4">
			<div class="flex items-center justify-between p-4 rounded-2xl bg-emerald-50/60 border border-emerald-100">
				<div>
					<h4 class="text-xs font-bold text-slate-900">Call & SMS Bridge সক্রিয় রাখুন</h4>
					<p class="text-[11px] text-slate-500">
						চালু থাকলে Android অ্যাপ ২.৫ সেকেন্ড পরপর পেন্ডিং Call/SMS কমান্ড পোল করবে
					</p>
				</div>
				<Switch bind:checked={enabled} />
			</div>

			<div class="space-y-1.5">
				<label class="text-xs font-bold text-slate-700" for="bridge-url">
					Website Base URL (অ্যাপ ও পিসি রেকর্ডারে ব্যবহার করুন)
				</label>
				<div class="flex items-center gap-2">
					<Input
						id="bridge-url"
						type="text"
						value={bridgeBaseUrl}
						readonly
						class="font-mono text-xs bg-slate-50 text-slate-700"
					/>
					<Button
						type="button"
						variant="outline"
						size="sm"
						onclick={() => copyText(bridgeBaseUrl, 'Website URL')}
						class="shrink-0 gap-1.5"
					>
						<Copy class="w-3.5 h-3.5" />
						<span>Copy</span>
					</Button>
				</div>
			</div>

			<div class="space-y-1.5">
				<label class="text-xs font-bold text-slate-700" for="site-name">Site Name</label>
				<Input
					id="site-name"
					type="text"
					bind:value={siteName}
					placeholder="Main Store"
					class="text-sm"
				/>
			</div>

			<div class="p-4 rounded-2xl bg-slate-50/80 border border-slate-200/80 space-y-4">
				<div class="flex items-center justify-between gap-2">
					<div class="flex items-center gap-2">
						<KeyRound class="w-4 h-4 text-emerald-600" />
						<span class="text-xs font-bold text-slate-800">HMAC-SHA256 Credentials</span>
					</div>
					<Button
						type="button"
						variant="outline"
						size="sm"
						onclick={generateCredentials}
						class="h-7 px-2.5 text-[11px] gap-1"
					>
						<RefreshCw class="w-3 h-3" />
						<span>Auto Generate</span>
					</Button>
				</div>

				<div class="space-y-1.5">
					<label class="text-xs font-bold text-slate-700" for="api-key">
						API Key (<code class="text-[11px]">X-API-KEY</code>)
					</label>
					<div class="flex items-center gap-2">
						<Input
							id="api-key"
							type="text"
							bind:value={apiKey}
							placeholder="brg_live_9f8a7b6c5d4e3f2a1b0c"
							class="font-mono text-xs bg-white"
						/>
						<Button
							type="button"
							variant="outline"
							size="sm"
							onclick={() => copyText(apiKey, 'API Key')}
							class="shrink-0 gap-1.5 bg-white"
						>
							<Copy class="w-3.5 h-3.5" />
							<span>Copy</span>
						</Button>
					</div>
				</div>

				<div class="space-y-1.5">
					<label class="text-xs font-bold text-slate-700" for="api-secret">
						API Secret (<code class="text-[11px]">HMAC-SHA256</code>)
					</label>
					<div class="flex items-center gap-2">
						<Input
							id="api-secret"
							type={showSecret ? 'text' : 'password'}
							bind:value={apiSecret}
							placeholder="মোবাইল অ্যাপ থেকে কপি করা Secret পেস্ট করুন"
							class="font-mono text-xs bg-white"
						/>
						<Button
							type="button"
							variant="outline"
							size="sm"
							onclick={() => (showSecret = !showSecret)}
							class="shrink-0 bg-white"
							aria-label={showSecret ? 'Hide secret' : 'Show secret'}
						>
							{#if showSecret}
								<EyeOff class="w-3.5 h-3.5" />
							{:else}
								<Eye class="w-3.5 h-3.5" />
							{/if}
						</Button>
					</div>
					<p class="text-[11px] text-slate-400">
						নিরাপত্তার জন্য সেভ করা Secret রিলোডের পর মাস্ক করা থাকবে (`••••••••`)।
					</p>
				</div>
			</div>

			<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
				<div class="space-y-1.5">
					<label class="text-xs font-bold text-slate-700" for="sim-slot">ডিফল্ট SIM স্লট</label>
					<select
						id="sim-slot"
						bind:value={defaultSimSlot}
						class="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-xs shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
					>
						<option value={0}>SIM 1 (Slot 0)</option>
						<option value={1}>SIM 2 (Slot 1)</option>
					</select>
				</div>

				<div class="space-y-1.5">
					<label class="text-xs font-bold text-slate-700" for="voice-preset">ডিফল্ট Voice Preset</label>
					<select
						id="voice-preset"
						bind:value={defaultVoicePreset}
						class="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-xs shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
					>
						<option value="Normal">Normal</option>
						<option value="Deep Male">Deep Male</option>
						<option value="Warm Female">Warm Female</option>
						<option value="Clear Support">Clear Support</option>
					</select>
				</div>
			</div>

			<Alert class="bg-slate-50 border-slate-200">
				<ShieldCheck class="w-4 h-4 text-emerald-600" />
				<AlertDescription class="text-[11px] text-slate-600 leading-relaxed">
					<strong class="text-slate-800">সেটআপ নির্দেশিকা:</strong> মোবাইল অ্যাপ থেকে <code>API Key</code> ও
					<code>API Secret</code> কপি করে এখানে সেভ করুন (অথবা Auto Generate ব্যবহার করে অ্যাপে বসান)। পরবর্তীতে
					<code>/api/bridge/*</code> এন্ডপয়েন্ট যুক্ত হলে অ্যাপের <strong>Test Ping</strong> দিয়ে সরাসরি কানেকশন
					ভেরিফাই করা যাবে।
				</AlertDescription>
			</Alert>
		</div>

		<Button
			type="button"
			disabled={isSaving}
			onclick={() => triggerSave()}
			class="w-full bg-[#10b981] hover:bg-[#059669] text-white font-bold gap-2"
		>
			<PhoneCall class="w-4 h-4" />
			<span>{isSaving ? 'সংরক্ষণ হচ্ছে...' : 'Bridge সেটিংস সংরক্ষণ করুন'}</span>
		</Button>
	</Card>
</div>
