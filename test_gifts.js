
const { WebcastPushConnection } = require('tiktok-live-connector');

async function check() {
    console.log('--- TikTok Gift Fetch Test ---');
    const dummyUser = 'tiktok'; // Using common user for test
    const tiktokLiveConnection = new WebcastPushConnection(dummyUser);

    try {
        console.log(`Connecting/Fetching Room ID for ${dummyUser}...`);
        await tiktokLiveConnection.fetchRoomId();
        console.log('Room ID:', tiktokLiveConnection.roomId);

        console.log('Fetching Available Gifts...');
        const gifts = await tiktokLiveConnection.fetchAvailableGifts();

        if (Array.isArray(gifts)) {
            console.log(`✅ Success! Fetched ${gifts.length} gifts.`);
            if (gifts.length > 0) {
                console.log('Sample Gift:', gifts[0].name, '(ID:', gifts[0].id, ')');
            }
        } else {
            console.error('❌ Failed: response is not an array.');
        }
    } catch (e) {
        console.error('❌ Fetch failed:', e.message);
        if (e.message.includes('offline')) {
            console.log('Note: "tiktok" user might be offline. Try another user if needed.');
        }
    }
}

check();
