import { makeSettingsPage } from '#lib/server/settings-page';
import type { PageServerLoad, Actions } from './$types';

const page = makeSettingsPage(
	'call_sms_bridge',
	{
		enabled: false,
		siteName: 'Main Store',
		apiKey: '',
		apiSecret: '',
		defaultSimSlot: 0,
		defaultVoicePreset: 'Normal'
	},
	['apiSecret']
);

export const load: PageServerLoad = page.load;
export const actions: Actions = page.actions;
