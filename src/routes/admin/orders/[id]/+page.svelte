<script lang="ts">
	import { enhance, deserialize } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import { confirmModal } from '#lib/stores/confirm.svelte';
	import { Card, Button, Badge } from '#lib/components/ui';
	import { CheckCircle2, Check, Printer, AlertCircle, MessageCircle } from 'lucide-svelte';
	import {
		OrderDetailsHeader,
		CustomerQuickBar,
		OrderedItemsTable,
		ProductUpsellSelector,
		OrderFinancialFooter,
		OrderCourierCard,
		CourierFraudCard,
		SmartPosFraudCard,
		CustomerProfileCard,
		OrderCallNotes,
		OrderVisitorMetaCard
	} from '../../_components/orders/index.ts';
	import { BridgeOrderPanel } from '../../_components/bridge/index.ts';

	let { data }: { data: any } = $props();

	// Reactive Order State
	let orderId = $state(data?.order?.id || '');
	let status = $state(data?.order?.status || 'pending');
	let customerName = $state(data?.order?.customerName || '');
	let customerPhone = $state(data?.order?.customerPhone || data?.order?.customerEmail || '');
	let altPhone = $state(data?.order?.alternatePhone || data?.order?.altPhone || '');
	let shippingAddress = $state(data?.order?.shippingAddress || '');
	let courierProvider = $state(data?.order?.courierProvider || '');
	let trackingCode = $state(data?.order?.trackingCode || '');
	let consignmentId = $state(data?.order?.consignmentId || '');
	let courierStatus = $state(data?.order?.courierStatus || '');
	let isCourierModalOpen = $state(false);
	let items = $state<any[]>(
		Array.isArray(data?.items) && data.items.length > 0
			? data.items
			: Array.isArray(data?.order?.items)
				? data.order.items
				: typeof data?.order?.items === 'string'
					? (() => {
							try {
								return JSON.parse(data.order.items);
							} catch {
								return [];
							}
						})()
					: []
	);
	let createdAt = $state(data?.order?.createdAt);

	// Financials
	let discount = $state(Number(data?.order?.discountAmount) || Number(data?.order?.discount) || 0);
	let deliveryFee = $state(Number(data?.order?.deliveryCharge) || Number(data?.order?.deliveryFee) || 60);
	let advancePaid = $state(Number(data?.order?.advancePayment) || Number(data?.order?.advancePaid) || 0);

	// Synchronize when data changes
	$effect(() => {
		if (data?.order) {
			orderId = data.order.id;
			status = data.order.status || 'pending';
			customerName = data.order.customerName || '';
			customerPhone = data.order.customerPhone || data.order.customerEmail || '';
			altPhone = data.order.alternatePhone || data.order.altPhone || '';
			shippingAddress = data.order.shippingAddress || '';
			if (Array.isArray(data.items) && data.items.length > 0) {
				items = data.items;
			} else if (Array.isArray(data.order.items)) {
				items = data.order.items;
			}
			discount = Number(data.order.discountAmount) || Number(data.order.discount) || 0;
			deliveryFee = Number(data.order.deliveryCharge) || Number(data.order.deliveryFee) || 60;
			advancePaid = Number(data.order.advancePayment) || Number(data.order.advancePaid) || 0;
			courierProvider = data.order.courierProvider || '';
			trackingCode = data.order.trackingCode || '';
			consignmentId = data.order.consignmentId || '';
			courierStatus = data.order.courierStatus || '';
			createdAt = data.order.createdAt;
		}
		if (data?.courierStats) {
			courierStats = data.courierStats;
		}
	});

	// Intelligence & Notes
	let courierStats = $state(data.courierStats);
	let callNotes = $state<any[]>(data.initialNotes || []);
	let isBanned = $state(false);
	let isSaving = $state(false);

	// Subtotal & Total
	let subtotal = $derived.by(() => {
		if (!Array.isArray(items)) return 0;
		return items.reduce((acc: number, it: any) => acc + (Number(it.price) * Number(it.quantity) || 0), 0);
	});

	let totalPayable = $derived.by(() => {
		const gross = subtotal;
		const disc = Math.max(0, Number(discount) || 0);
		const del = Math.max(0, Number(deliveryFee) || 0);
		const adv = Math.max(0, Number(advancePaid) || 0);
		return Math.max(0, gross - disc + del - adv);
	});

	// Cart Actions
	function handleUpdateQuantity(index: number, newQty: number) {
		if (newQty <= 0) {
			handleRemoveItem(index);
			return;
		}
		items[index].quantity = newQty;
	}

	function handleRemoveItem(index: number) {
		const removed = items[index];
		items = items.filter((_, i: number) => i !== index);
		toast.info(`"${removed.name}" আইটেমটি সরানো হয়েছে`);
	}

	function handleAddProduct(product: any) {
		const stockCount =
			product.totalStock !== undefined && product.totalStock !== null
				? Number(product.totalStock)
				: product.stock !== undefined && product.stock !== null
					? Number(product.stock)
					: 0;
		const isStockOut = product.inStock === false || stockCount <= 0;

		const existingIndex = items.findIndex((it: any) => it.id === product.id);
		if (existingIndex > -1) {
			items[existingIndex].quantity += 1;
			toast.info(`"${product.name}" এর পরিমাণ বৃদ্ধি করা হয়েছে (+১)`);
		} else {
			items = [
				...items,
				{
					id: product.id,
					name: product.name,
					price: product.price,
					quantity: 1,
					image: product.image,
					variant: product.category !== '-' ? product.category : '',
					currentStock: stockCount,
					isStockOut: isStockOut
				}
			];
			if (isStockOut) {
				toast.warning(`"${product.name}" (স্টক শেষ) অর্ডারে যুক্ত হয়েছে!`);
			} else {
				toast.success(`"${product.name}" অর্ডারে যুক্ত হয়েছে!`);
			}
		}
	}

	// Status & Flow Actions
	let saveFormEl: HTMLFormElement | null = $state(null);

	function handleSave() {
		if (!saveFormEl) return;
		isSaving = true;
		saveFormEl.requestSubmit();
	}

	function handleStatusChange(newStatus: string) {
		status = newStatus;
		handleSave();
	}

	function handleConfirm() {
		status = 'confirmed';
		handleSave();
	}

	async function handleCancel() {
		const ok = await confirmModal({
			title: 'অর্ডার বাতিল করবেন?',
			message: 'এই অর্ডারটি বাতিল হিসেবে চিহ্নিত হবে। এরপর স্ট্যাটাস পরিবর্তন করা নাও যেতে পারে।',
			confirmText: 'হ্যাঁ, বাতিল করুন',
			variant: 'destructive',
			icon: 'alert'
		});
		if (!ok) return;
		status = 'cancelled';
		handleSave();
	}

	function handlePrint() {
		window.print();
	}

	function handleSendToCourier() {
		isCourierModalOpen = true;
	}

	async function handleAddNote(noteText: string, callStatus?: string) {
		if (!noteText.trim() || !orderId) return;

		const formData = new FormData();
		formData.append('orderId', orderId);
		formData.append('note', noteText.trim());
		if (callStatus) {
			formData.append('callStatus', callStatus);
		}

		try {
			const res = await fetch('?/addNote', {
				method: 'POST',
				body: formData,
				headers: {
					'x-sveltekit-action': 'true'
				}
			});

			const result = deserialize(await res.text());
			if (result.type === 'success' && (result.data as any)?.note) {
				const savedNote = (result.data as any).note;
				callNotes = [savedNote, ...callNotes];
				if ((result.data as any)?.updatedStatus) {
					status = (result.data as any).updatedStatus;
					toast.success(`নোট সংরক্ষিত হয়েছে এবং অর্ডারের স্ট্যাটাস আপডেট হয়েছে!`);
				} else {
					toast.success('নোট সফলভাবে ডাটাবেজে সংরক্ষণ করা হয়েছে!');
				}
			} else if (result.type === 'failure') {
				toast.error((result.data as any)?.message || 'নোট সেভ করতে সমস্যা হয়েছে!');
			} else {
				toast.success('নোট সংরক্ষিত হয়েছে!');
			}
		} catch (err) {
			console.error('Failed to save order note:', err);
			toast.error('নোট সংরক্ষণ ব্যর্থ হয়েছে!');
		}
	}

	async function handleDeleteNote(noteId: string) {
		if (!noteId) return;
		const formData = new FormData();
		formData.append('noteId', noteId);

		try {
			const res = await fetch('?/deleteNote', {
				method: 'POST',
				body: formData,
				headers: {
					'x-sveltekit-action': 'true'
				}
			});

			const result = deserialize(await res.text());
			if (result.type === 'success') {
				callNotes = callNotes.filter((n) => n.id !== noteId);
				toast.success('নোট মুছে ফেলা হয়েছে!');
			} else {
				toast.error('নোট মুছতে সমস্যা হয়েছে!');
			}
		} catch (err) {
			console.error('Failed to delete note:', err);
			toast.error('নোট মুছতে সমস্যা হয়েছে!');
		}
	}

	function handleToggleBan() {
		isBanned = !isBanned;
		if (isBanned) {
			toast.info(`কাস্টমার (${customerPhone}) এবং আইপি ব্লক করা হয়েছে!`);
		} else {
			toast.info(`কাস্টমার ব্লক প্রত্যাহার করা হয়েছে!`);
		}
	}
</script>

<svelte:head>
	<title>Order #{data.order?.orderNumber || orderId.slice(0, 8)} - বিস্তারিত ও সম্পাদনা | Admin</title>
</svelte:head>

<div class="space-y-4 pb-12 print:p-0 print:space-y-2">
	
	<!-- 1. Header with Actions -->
	<div class="print:hidden">
		<OrderDetailsHeader
			{orderId}
			orderNumber={data.order?.orderNumber}
			bind:status
			{createdAt}
			{isSaving}
			onStatusChange={handleStatusChange}
			onConfirm={handleConfirm}
			onCancel={handleCancel}
			onSave={handleSave}
			onPrint={handlePrint}
			onSendToCourier={handleSendToCourier}
		/>
	</div>

	<!-- Incomplete / Abandoned Order Context Banner -->
	{#if status === 'incomplete'}
		<div class="print:hidden p-3.5 rounded-2xl bg-amber-50/90 border border-amber-200/80 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-amber-900 shadow-2xs">
			<div class="flex items-center gap-3">
				<div class="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-800 flex items-center justify-center shrink-0">
					<AlertCircle class="w-5 h-5 text-amber-600" />
				</div>
				<div>
					<div class="flex items-center gap-2">
						<span class="text-xs sm:text-sm font-bold text-slate-900">ইনকমপ্লিট / ড্রপ-অফ অর্ডার</span>
						<span class="px-2 py-0.5 rounded-full text-[10px] bg-amber-100 text-amber-800 font-bold border border-amber-300">
							{data.order?.dropOffStage || 'ফর্ম অসম্পূর্ণ'}
						</span>
					</div>
					<p class="text-[11px] text-amber-800/80 mt-0.5">
						গ্রাহক ল্যান্ডিং পেজে ফর্ম পূরণ শুরু করার পর অর্ডার ড্রপ করেছেন। নিচের বার থেকে তথ্য হালনাগাদ করে সরাসরি কনফার্ম করুন।
					</p>
				</div>
			</div>
			<div class="flex items-center gap-2 shrink-0 w-full sm:w-auto justify-end">
				{#if customerPhone}
					<a
						href="https://wa.me/{customerPhone.replace(/[^0-9]/g, '').startsWith('88') ? customerPhone.replace(/[^0-9]/g, '') : '88' + customerPhone.replace(/[^0-9]/g, '')}?text={encodeURIComponent(`আসসালামু আলাইকুম ${customerName || 'গ্রাহক'}, আমাদের স্টোর থেকে যোগাযোগ করছি। আপনার শুরু করা অর্ডারটি কনফার্ম করতে চাইলে আমাদের জানান। ধন্যবাদ!`)}"
						target="_blank"
						class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors shadow-2xs"
					>
						<MessageCircle class="w-3.5 h-3.5" />
						<span>WhatsApp</span>
					</a>
				{/if}
				<button
					type="button"
					onclick={handleConfirm}
					class="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors shadow-2xs cursor-pointer"
				>
					<CheckCircle2 class="w-3.5 h-3.5" />
					<span>কনফার্ম অর্ডারে রূপান্তর</span>
				</button>
			</div>
		</div>
	{/if}

	<!-- 2. Customer Quick Edit Bar -->
	<div class="print:hidden">
		<CustomerQuickBar
			{orderId}
			bind:customerName
			bind:customerPhone
			bind:altPhone
			bind:shippingAddress
			onShowToast={(msg) => toast.success(msg)}
		/>
	</div>

	<!-- 3. Master Grid (Left 8 cols: Products & Financials | Right 4 cols: Customer Info) -->
	<div class="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start print:hidden">
		
		<!-- Left Section: Products & Financials (8 cols - Pure GPU-accelerated Sticky Docking) -->
		<div class="lg:col-span-8 space-y-4 flex flex-col lg:sticky lg:top-24 self-start">
			<!-- Row 1: Ordered Items (Left) + Product Upsell (Middle) -->
			<div class="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
				<!-- Scope 1: Ordered Items (Left side, scrollable if many items, zero white gap) -->
				<div>
					<OrderedItemsTable
						bind:items
						onUpdateQuantity={handleUpdateQuantity}
						onRemoveItem={handleRemoveItem}
					/>
				</div>

				<!-- Scope 2: Product Search / Upsell (Middle, scrollable catalog, zero white gap) -->
				<div>
					<ProductUpsellSelector
						catalogProducts={data.availableProducts || data.products || []}
						orderedItems={items}
						onAddProduct={handleAddProduct}
					/>
				</div>
			</div>

			<!-- Row 2: Financial Summary Footer Bar (Placed cleanly below products) -->
			<div>
				<OrderFinancialFooter
					{subtotal}
					bind:discount
					bind:deliveryFee
					bind:advancePaid
					{isSaving}
					onSave={handleSave}
					onConfirm={handleConfirm}
					onPrint={handlePrint}
				/>
			</div>
		</div>

		<!-- Right Section: Intelligence & Customer History (4 cols - Intact) -->
		<div class="lg:col-span-4 space-y-4 flex flex-col">
			<!-- Active Courier Consignment & Live Booking -->
			<OrderCourierCard
				orderId={orderId}
				orderNumber={data.order?.orderNumber}
				customerName={customerName}
				customerPhone={customerPhone}
				shippingAddress={shippingAddress}
				codAmount={totalPayable}
				bind:courierProvider
				bind:trackingCode
				bind:consignmentId
				bind:courierStatus
				bind:isModalOpen={isCourierModalOpen}
				availableCouriers={data.courierMethods}
				defaultCourier={data.defaultCourier}
				onBookingSuccess={(res) => {
					status = 'shipped';
					handleAddNote(`পার্সেল ${res.courierName}-এ বুকিং সম্পন্ন। ট্র্যাকিং আইডি: ${res.trackingCode}`);
				}}
			/>

			<!-- SIM Call & SMS via Android Bridge (hidden while the bridge is off) -->
			{#key orderId}
				<BridgeOrderPanel
					{orderId}
					orderNumber={data.order?.orderNumber}
					{customerName}
					{customerPhone}
					{totalPayable}
					storeName={data.websiteInfo?.websiteName || 'Store'}
				/>
			{/key}

			<!-- SmartPOS Fraud Check -->
			<SmartPosFraudCard phone={customerPhone} />

			<!-- Courier Fraud Check -->
			<CourierFraudCard
				phone={customerPhone}
				bind:stats={courierStats}
				storeName={data.websiteInfo?.websiteName || 'Store'}
			/>

			<!-- Call Notes & Timeline -->
			<OrderCallNotes
				bind:notes={callNotes}
				onAddNote={handleAddNote}
				onDeleteNote={handleDeleteNote}
			/>

			<!-- Customer Lifetime Profile -->
			<CustomerProfileCard
				{customerName}
				{customerPhone}
				{shippingAddress}
				pastOrders={data.pastOrders}
				currentOrderId={orderId}
			/>

			<!-- Visitor & Device Info -->
			<OrderVisitorMetaCard
				meta={data.visitorMeta}
				bind:isBanned
				onToggleBan={handleToggleBan}
			/>
		</div>

	</div>

</div>

<!-- Hidden Action Form for Server Persistence via SvelteKit Form Actions -->
<form
	bind:this={saveFormEl}
	action="?/saveOrder"
	method="POST"
	use:enhance={() => {
		return async ({ result, update }) => {
			await update();
			isSaving = false;
			if (result.type === 'success') {
				toast.success('অর্ডার তথ্য সফলভাবে ডাটাবেজে সংরক্ষিত হয়েছে!');
			} else if (result.type === 'failure') {
				toast.error((result.data as any)?.message || 'সেভ করতে সমস্যা হয়েছে!');
			}
		};
	}}
	class="hidden"
>
	<input type="hidden" name="orderId" value={orderId} />
	<input type="hidden" name="customerName" value={customerName} />
	<input type="hidden" name="customerPhone" value={customerPhone} />
	<input type="hidden" name="altPhone" value={altPhone} />
	<input type="hidden" name="shippingAddress" value={shippingAddress} />
	<input type="hidden" name="items" value={JSON.stringify(items)} />
	<input type="hidden" name="discount" value={discount} />
	<input type="hidden" name="deliveryFee" value={deliveryFee} />
	<input type="hidden" name="advancePaid" value={advancePaid} />
	<input type="hidden" name="total" value={totalPayable} />
	<input type="hidden" name="status" value={status} />
</form>


<!-- Printable Invoice / Challan Template (Active on window.print) -->
<div class="hidden print:block p-8 bg-white text-black font-sans max-w-2xl mx-auto border border-black/20 rounded">
	<!-- Invoice Header -->
	<div class="flex justify-between items-start border-b border-black pb-4">
		<div>
			<h1 class="text-2xl font-black tracking-tight">{data.websiteInfo?.websiteName || 'Store'}</h1>
			<p class="text-xs text-gray-600">e-Commerce Delivery Invoice & Delivery Challan</p>
		</div>
		<div class="text-right">
			<div class="text-lg font-black font-mono">#{orderId}</div>
			<div class="text-xs text-gray-500">তারিখ: {new Date().toLocaleDateString('bn-BD')}</div>
			<div class="text-xs font-bold uppercase mt-1">স্ট্যাটাস: {status}</div>
		</div>
	</div>

	<!-- Customer & Courier Info -->
	<div class="grid grid-cols-2 gap-4 py-4 border-b border-gray-300 text-xs">
		<div>
			<h3 class="font-bold text-gray-800 uppercase text-[10px]">কাস্টমার বিবরণ:</h3>
			<p class="font-bold text-sm mt-1">{customerName}</p>
			<p class="font-mono mt-0.5">মোবাইল: {customerPhone}</p>
			{#if altPhone}
				<p class="font-mono">বিকল্প: {altPhone}</p>
			{/if}
			<p class="mt-1 text-gray-700">{shippingAddress}</p>
		</div>
		<div class="text-right">
			<h3 class="font-bold text-gray-800 uppercase text-[10px]">ডেলিভারি পার্টনার:</h3>
			<p class="font-bold text-sm mt-1">Steadfast Courier Ltd.</p>
			<p class="text-gray-600">ক্যাশ অন ডেলিভারি (COD)</p>
		</div>
	</div>

	<!-- Items Table -->
	<div class="py-4 border-b border-gray-300">
		<table class="w-full text-xs text-left">
			<thead>
				<tr class="border-b border-gray-400 font-bold uppercase text-[10px]">
					<th class="py-1">বিবরণ</th>
					<th class="py-1 text-center">পরিমাণ</th>
					<th class="py-1 text-right">মূল্য</th>
					<th class="py-1 text-right">মোট</th>
				</tr>
			</thead>
			<tbody class="divide-y divide-gray-200">
				{#each items as item}
					<tr>
						<td class="py-2 font-medium">{item.name}</td>
						<td class="py-2 text-center font-mono">{item.quantity}</td>
						<td class="py-2 text-right font-mono">৳{item.price}</td>
						<td class="py-2 text-right font-mono font-bold">৳{item.price * item.quantity}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>

	<!-- Calculation Summary -->
	<div class="py-3 flex justify-end text-xs">
		<div class="w-48 space-y-1 font-mono">
			<div class="flex justify-between">
				<span>সাবটোটাল:</span>
				<span>৳{subtotal}</span>
			</div>
			{#if discount > 0}
				<div class="flex justify-between text-gray-600">
					<span>ডিসকাউন্ট:</span>
					<span>- ৳{discount}</span>
				</div>
			{/if}
			<div class="flex justify-between">
				<span>ডেলিভারি চার্জ:</span>
				<span>+ ৳{deliveryFee}</span>
			</div>
			{#if advancePaid > 0}
				<div class="flex justify-between text-gray-600">
					<span>অগ্রিম গৃহীত:</span>
					<span>- ৳{advancePaid}</span>
				</div>
			{/if}
			<div class="flex justify-between font-bold text-sm border-t border-black pt-1">
				<span>কাস্টমার থেকে প্রদেয়:</span>
				<span>৳{totalPayable}</span>
			</div>
		</div>
	</div>

	<!-- Signature -->
	<div class="pt-8 flex justify-between text-[11px] text-gray-500">
		<div class="border-t border-gray-400 pt-1 w-32 text-center">কাস্টমার স্বাক্ষর</div>
		<div class="border-t border-gray-400 pt-1 w-32 text-center">অনুমোদনকারী স্বাক্ষর</div>
	</div>
</div>

