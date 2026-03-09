
const fetch = (...args) => import('node-fetch').then(({ default: fetch }) => fetch(...args));

async function testProxy() {
    const giftUrl = "https://p19-webcast.tiktokcdn.com/img/maliva/webcast-va/rose_aaa_new_202007~tplv-obj.png";
    const proxyUrl = `http://localhost:3000/api/proxy-image?url=${encodeURIComponent(giftUrl)}`;

    console.log('Testing Proxy for URL:', giftUrl);
    console.log('Proxy URL:', proxyUrl);

    try {
        const response = await fetch(proxyUrl);
        console.log('Response Status:', response.status);
        console.log('Response Content-Type:', response.headers.get('content-type'));

        if (response.ok) {
            const buffer = await response.arrayBuffer();
            console.log('Successfully fetched buffer of size:', buffer.byteLength);
        } else {
            console.log('Failed to fetch. Body:', await response.text());
        }
    } catch (e) {
        console.error('Error during test:', e.message);
        console.log('Make sure the server is running on port 3000!');
    }
}

testProxy();
