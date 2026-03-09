
const https = require('https');

const username = 'tiktok'; // Test username

async function testFetch() {
    try {
        const response = await fetch(`https://www.tiktok.com/@${username}`, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Referer': 'https://www.tiktok.com/'
            }
        });
        
        const html = await response.text();
        console.log('Status:', response.status);
        
        // Try to find og:image
        const match = html.match(/property="og:image" content="([^"]+)"/);
        if (match) {
            console.log('Found og:image:', match[1]);
        } else {
            console.log('No og:image found');
        }
        
        // Try to find avatar via other regex
        const imgMatch = html.match(/src="([^"]+)"[^>]*class="[^"]*avatar[^"]*"/);
         if (imgMatch) {
            console.log('Found avatar class:', imgMatch[1]);
        }
        
    } catch (e) {
        console.error('Error:', e);
    }
}

testFetch();
