// =====================================================
// 🚀 BOT.JS - TikTok Live Connector & Backend Server (Socket.IO)
// 🏆 + LOCAL SIRALAMA SİSTEMİ (Database-Free)
// =====================================================
const express = require('express');
const http = require('http');
const socketIO = require('socket.io');
const { WebcastPushConnection, SignConfig } = require('tiktok-live-connector');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cors = require('cors');
const { spawn } = require('child_process'); // 🔄 Self-restart için gerekli


const app = express();
const server = http.createServer(app);
const io = socketIO(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    },
    path: "/socket.io/"
});

app.use(cors());
app.use(express.json());
app.use(express.static('.'));

// ─────────────────────────────────────────────────
// CONFIG
// ─────────────────────────────────────────────────

const CONFIG = {
    PORT: 3000
};


// Aktif bağlantıları takip et
let aktifKullaniciSayisi = 0;
const aktifTikTokBaglantilari = new Map(); // Her client için TikTok bağlantısı
global.PHOTO_MODE_SERVER = true; // 📸 Başlangıçta false, sonra client'tan güncellenecek

// ─────────────────────────────────────────────────
// 🏆 COMPETITION SERVICE (Lordship Yarışması)
// ─────────────────────────────────────────────────

class CompetitionService {
    constructor(io) {
        this.io = io;
        this.active = false;
        this.paused = false;
        this.timer = 0;
        this.maxTime = 60;
        this.participants = new Map(); // username -> {avatar, miktar}
        this.totalReward = 0;
        this.interval = null;
        this.hakimiyetAktif = false;
        this.pendingStart = null;
        this.settingsPath = path.join(__dirname, 'settings.json');
        this.loadSettings();
    }

    loadSettings() {
        try {
            if (fs.existsSync(this.settingsPath)) {
                const data = JSON.parse(fs.readFileSync(this.settingsPath, 'utf8'));
                this.maxTime = data.yarismaSuresi || 60;
                console.log(`📂 Ayarlar yüklendi: Yarışma Süresi = ${this.maxTime}s`);
            }
        } catch (e) {
            console.error("⚠️ Ayarlar yüklenemedi:", e.message);
        }
    }

    saveSettings() {
        try {
            const data = { yarismaSuresi: this.maxTime };
            fs.writeFileSync(this.settingsPath, JSON.stringify(data, null, 2));
        } catch (e) {
            console.error("⚠️ Ayarlar kaydedilemedi:", e.message);
        }
    }

    start(initialData = null) {
        if (this.active) return;

        // 🛡️ HAKİMİYET VARSA KUYRUĞA AL
        if (this.hakimiyetAktif) {
            console.log("⏳ Hakimiyet aktif, yarışma kuyruğa alındı.");
            this.pendingStart = initialData || true;
            this.io.emit('yarisma-kuyrukta', { sebep: 'hakimiyet' });
            return;
        }

        this.active = true;
        this.paused = false;
        this.timer = this.maxTime;
        this.participants.clear();
        this.totalReward = 0;

        if (initialData) {
            // Manuel katılımcı listesi varsa
            if (initialData.participants && Array.isArray(initialData.participants)) {
                console.log(`📋 Manuel katılımcı listesi işleniyor (${initialData.participants.length} kişi)...`);
                for (const p of initialData.participants) {
                    // Avatar şimdilik varsayılan, sonra güncellenebilir
                    const defaultAvatar = 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/gift_gray_placeholder~tplv-obj.png';
                    this.addAmount(p.name, defaultAvatar, parseInt(p.count) || 0);
                }
            }
            // Tekil başlatma (eski yöntem veya hakimiyet sırası)
            else if (initialData.username) {
                this.addAmount(initialData.username, initialData.avatar, initialData.miktar);
            }
        }

        this.startTimer();
        console.log("🏆 Hükümdarlık Yarışması Başladı!");
        this.broadcastStatus();
    }

    addAmount(username, avatar, miktar) {
        if (!this.active) {
            this.start({ username, avatar, miktar });
            return;
        }

        const current = this.participants.get(username) || { avatar, miktar: 0 };
        current.miktar += miktar;
        current.avatar = avatar || current.avatar;
        this.participants.set(username, current);

        this.totalReward += miktar;
        this.timer = this.maxTime; // Süreyi sıfırla

        console.log(`🎁 Yarışma Atışı: ${username} +${miktar} (Toplam: ${current.miktar})`);
        this.broadcastStatus();
    }

    togglePause() {
        if (!this.active) return;
        this.paused = !this.paused;
        console.log(this.paused ? "⏸️ Yarışma DURAKLATILDI" : "▶️ Yarışma DEVAM EDİYOR");
        this.broadcastStatus();
    }

    cancel() {
        if (!this.active) return;
        console.log("❌ Yarışma İPTAL EDİLDİ");
        this.stop();
        this.io.emit('yarisma-bitti', { iptal: true });
    }

    stop() {
        this.active = false;
        this.paused = false;
        if (this.interval) clearInterval(this.interval);
        this.interval = null;
    }

    startTimer() {
        if (this.interval) clearInterval(this.interval);
        this.interval = setInterval(() => {
            if (this.active && !this.paused) {
                this.timer--;
                if (this.timer <= 0) {
                    this.finish();
                } else {
                    this.broadcastStatus();
                }
            }
        }, 1000);
    }

    finish() {
        const sorted = Array.from(this.participants.entries())
            .map(([username, data]) => ({ username, ...data }))
            .sort((a, b) => b.miktar - a.miktar);

        const winner = sorted[0];
        console.log(`🏁 Yarışma Bitti! Kazanan: ${winner ? winner.username : 'Yok'}`);

        this.io.emit('yarisma-bitti', {
            winner: winner,
            totalReward: this.totalReward,
            participants: sorted
        });

        this.stop();

        // Kuyruktaki yarışmayı başlat (Kullanıcı İsteği)
        if (this.pendingStart) {
            setTimeout(() => {
                console.log("🔄 Kuyruktaki yarışma başlatılıyor...");
                this.start(this.pendingStart === true ? null : this.pendingStart);
                this.pendingStart = null;
            }, 2000);
        }
    }

    broadcastStatus() {
        const sorted = Array.from(this.participants.entries())
            .map(([username, data]) => ({
                username,
                avatar: data.avatar,
                miktar: data.miktar
            }))
            .sort((a, b) => b.miktar - a.miktar)
            .map((p, i) => ({ ...p, isLider: i === 0 }));

        this.io.emit('yarisma-durum', {
            aktif: this.active,
            duraklatildi: this.paused,
            kalanSure: this.timer,
            toplam: this.totalReward,
            yarismacalar: sorted
        });
    }
}

const competitionService = new CompetitionService(io);

// ─────────────────────────────────────────────────
// 📸 IMAGE SERVICE (Direkt TikTok URL)
// ─────────────────────────────────────────────────

class ImageService {
    constructor() {
        this.cacheDir = path.join(__dirname, 'cache');
        this.ensureCacheDirs();
    }

    ensureCacheDirs() {
        if (!fs.existsSync(this.cacheDir)) {
            fs.mkdirSync(this.cacheDir, { recursive: true });
        }
    }

    getCacheFilePath(url) {
        const safeName = crypto.createHash('md5').update(url).digest('hex');
        return path.join(this.cacheDir, `${safeName}.jpg`);
    }

    // Proxy ile resim getir (Hediye ikonları vb. için)
    async getImage(url, res) {
        if (!url) return res.status(400).send('URL missing');

        const cacheFile = this.getCacheFilePath(url);

        // Önbellekte varsa hemen gönder
        if (fs.existsSync(cacheFile)) {
            const stats = fs.statSync(cacheFile);
            if (stats.size > 0) {
                res.setHeader('Content-Type', 'image/jpeg');
                res.setHeader('Cache-Control', 'public, max-age=604800');
                return fs.createReadStream(cacheFile).pipe(res);
            } else {
                fs.unlinkSync(cacheFile);
            }
        }

        // Bekleyen aynı istek varsa ona bağlan
        if (this.pendingRequests.has(url)) {
            try {
                await this.pendingRequests.get(url);
                if (fs.existsSync(cacheFile)) {
                    res.setHeader('Content-Type', 'image/jpeg');
                    res.setHeader('Cache-Control', 'public, max-age=604800');
                    return fs.createReadStream(cacheFile).pipe(res);
                }
            } catch (err) { }
        }

        // Direkt fetch ile indir
        const fetchPromise = this._fetchImage(url, cacheFile);
        this.pendingRequests.set(url, fetchPromise);

        try {
            const result = await fetchPromise;

            if (result.buffer) {
                res.setHeader('Content-Type', 'image/jpeg');
                res.setHeader('Cache-Control', 'public, max-age=604800');
                res.send(result.buffer);
            } else if (result.redirectUrl) {
                res.redirect(result.redirectUrl);
            } else {
                throw new Error('Image fetch failed');
            }
        } catch (error) {
            console.error('❌ Image fetch failed:', error.message);
            res.status(404).send('Image fetch failed');
        } finally {
            this.pendingRequests.delete(url);
        }
    }

    // Basit HTTP fetch ile resim indir
    async _fetchImage(targetUrl, cachePath) {
        try {
            const response = await fetch(targetUrl, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                    'Referer': 'https://www.tiktok.com/',
                    'Accept': 'image/*'
                },
                signal: AbortSignal.timeout(15000)
            });

            if (response.ok) {
                const contentType = response.headers.get('content-type') || '';
                if (contentType.startsWith('image/')) {
                    const arrayBuffer = await response.arrayBuffer();
                    const buffer = Buffer.from(arrayBuffer);
                    if (buffer.length > 100) {
                        fs.writeFileSync(cachePath, buffer);
                        console.log('⚡ Resim indirildi ve önbelleğe alındı');
                        return { buffer, redirectUrl: null };
                    }
                }
            }

            // Başarısızsa redirect olarak dön
            return { buffer: null, redirectUrl: targetUrl };

        } catch (err) {
            console.log(`⚠️ Resim fetch hatası: ${err.message}`);
            if (targetUrl.startsWith('http')) {
                return { buffer: null, redirectUrl: targetUrl };
            }
            throw err;
        }
    }
}

const imageService = new ImageService();

// ─────────────────────────────────────────────────
// SOCKET.IO SERVER
// ─────────────────────────────────────────────────

io.on('connection', (clientSocket) => {
    console.log('✅ Yeni kullanıcı bağlandı:', clientSocket.id);
    aktifKullaniciSayisi++;

    io.emit('aktifSayiGuncelle', aktifKullaniciSayisi);

    clientSocket.on('ping', () => {
        clientSocket.emit('pong');
    });

    clientSocket.on('tiktokBaglan', async (kullaniciAdi) => {
        console.log(`🔌 ${kullaniciAdi} için TikTok Live bağlantısı kuruluyor...`);

        if (aktifTikTokBaglantilari.has(clientSocket.id)) {
            const oldConn = aktifTikTokBaglantilari.get(clientSocket.id);
            try { oldConn.disconnect(); } catch (e) { }
        }

        try {
            const tiktokConnection = new WebcastPushConnection(kullaniciAdi, {
                processInitialData: true,
                enableExtendedGiftInfo: true,
                enableWebsocketUpgrade: true,
                requestPollingIntervalMs: 1000,
                requestOptions: { timeout: 20000 },
                websocketOptions: { timeout: 20000 },
                fetchRoomIdFromEulerStream: false // Euler Stream izin hatası önleme
            });

            const state = await tiktokConnection.connect();
            console.log(`🚀 ${kullaniciAdi} bağlandı! Room ID: ${state.roomId}`);

            // ─── STREAMER AVATAR UPDATE ───
            // TikWM kaldırıldı - avatar TikTok Live Connector'dan alınacak
            console.log(`📸 ${kullaniciAdi} bağlantısı kuruldu (avatar TikTok'tan alınacak)`);


            aktifTikTokBaglantilari.set(clientSocket.id, tiktokConnection);

            clientSocket.emit('durum', {
                mesaj: `✅ ${kullaniciAdi} yayınına başarıyla girildi!`
            });

            // ====== TİKTOK EVENT'LERİ ======

            // Gift (Hediye) Event
            tiktokConnection.on('gift', async (data) => {
                if (data.giftType === 1 && !data.repeatEnd) {
                    return;
                }

                // 📸 Direkt TikTok Live Connector'dan gelen avatar URL
                const avatarUrl = data.profilePictureUrl || '';

                leaderboardService.logDonation(
                    kullaniciAdi,
                    data.uniqueId,
                    data.nickname,
                    avatarUrl,
                    data.giftName,
                    data.repeatCount,
                    (data.diamondCount || 0) * data.repeatCount
                );

                const uniqueMsgId = data.msgId || `${data.userId}-${data.giftId}-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;

                clientSocket.emit('tiktokGift', {
                    uniqueId: data.uniqueId,
                    msgId: uniqueMsgId,
                    userId: data.userId,
                    nickname: data.nickname,
                    profilePictureUrl: avatarUrl,
                    giftId: data.giftId,
                    giftName: data.giftName,
                    repeatCount: data.repeatCount,
                    amount: (data.diamondCount || 0) * data.repeatCount,
                    diamondCount: data.diamondCount || 0,
                    giftType: data.giftType
                });

                console.log(`🎁 ${data.uniqueId} → ${data.giftName} x${data.repeatCount}`);
            });

            // Like (Beğeni) Event
            tiktokConnection.on('like', (data) => {
                clientSocket.emit('tiktokLike', {
                    uniqueId: data.uniqueId,
                    nickname: data.nickname,
                    profilePictureUrl: data.profilePictureUrl || '',
                    likeCount: data.likeCount,
                    totalLikeCount: data.totalLikeCount
                });
            });

            // Chat (Mesaj) Event
            tiktokConnection.on('chat', async (data) => {
                // ❌ Sohbet için artık Puppeteer (ImageService) çağrılmıyor
                clientSocket.emit('tiktokChat', {
                    uniqueId: data.uniqueId,
                    nickname: data.nickname,
                    profilePictureUrl: data.profilePictureUrl, // TikTok'tan gelen 100x100
                    comment: data.comment
                });
            });

            // Share (Paylaşım) Event
            tiktokConnection.on('share', (data) => {
                clientSocket.emit('tiktokShare', {
                    uniqueId: data.uniqueId,
                    nickname: data.nickname
                });
            });

            // Follow (Takip) Event
            tiktokConnection.on('social', (data) => {
                if (data.displayType && data.displayType.includes('share')) return;
                if (data.label && data.label.includes('shared')) return;
                if (data.label && data.label.includes('paylaştı')) return;

                clientSocket.emit('tiktokFollow', {
                    uniqueId: data.uniqueId,
                    nickname: data.nickname,
                    profilePictureUrl: data.profilePictureUrl || ''
                });
            });

            tiktokConnection.on('streamEnd', () => {
                console.log('⚠️ Yayın sona erdi');
                clientSocket.emit('durum', { mesaj: 'Yayın sona erdi' });
            });

            tiktokConnection.on('error', (err) => {
                console.error('TikTok bağlantı hatası:', err);
                clientSocket.emit('durum', { mesaj: 'Bağlantı hatası (tekrar deneniyor...)' });
            });

        } catch (error) {
            console.error('Bağlantı hatası:', error);
            clientSocket.emit('durum', { mesaj: 'Bağlantı hatası: ' + error.message });
        }
    });

    // 🏆 HÜKÜMDARLIK YARIŞMASI EVENTLERİ
    clientSocket.on('yarisma-atis', (data) => {
        competitionService.addAmount(data.username, data.avatar, data.miktar);
    });

    clientSocket.on('yarisma-baslat', (data) => {
        // Data: { sure: 60, participants: [...] } veya sadece sure (int)
        let duration = 60;
        let participants = null;

        if (typeof data === 'object') {
            duration = parseInt(data.sure) || 60;
            participants = data.participants;
        } else {
            duration = parseInt(data) || 60;
        }

        competitionService.maxTime = duration;
        console.log(`🏁 Manuel yarışma başlatma isteği: ${duration}s`);

        competitionService.start({ participants });
    });

    clientSocket.on('yarisma-durdur', () => {
        competitionService.togglePause();
    });

    clientSocket.on('yarisma-iptal', () => {
        competitionService.cancel();
    });

    clientSocket.on('yarisma-sure-guncelle', (sure) => {
        const yeniSure = parseInt(sure) || 60;
        competitionService.maxTime = yeniSure;
        competitionService.saveSettings(); // Kalıcı kaydet

        // Eğer yarışma aktifse zamanlayıcıyı da yeni süreye çek
        if (competitionService.active) {
            competitionService.timer = yeniSure;
            competitionService.broadcastStatus();
        }

        console.log(`⚙️ Yarışma süresi güncellendi: ${yeniSure}s`);
    });

    // 🛡️ HAKİMİYET TAKİBİ
    clientSocket.on('hakimiyet-basladi', () => {
        console.log("🤴 Hakimiyet geri sayımı başladı, yarışmalar bekletilecek.");
        competitionService.hakimiyetAktif = true;
    });

    clientSocket.on('hakimiyet-bitti', () => {
        console.log("✅ Hakimiyet bitti, bekleyen bir şey var mı kontrol ediliyor...");
        competitionService.hakimiyetAktif = false;

        if (competitionService.pendingStart) {
            console.log("🔄 Hakimiyet bitti, kuyruktaki yarışma başlatılıyor...");
            competitionService.io.emit('yarisma-kuyrukta', { iptal: true }); // Kuyruk UI gizle
            competitionService.start(competitionService.pendingStart === true ? null : competitionService.pendingStart);
            competitionService.pendingStart = null;
        }
    });

    // 📸 FOTO MODU GÜNCELLEME & RESTART
    clientSocket.on('foto-modu-guncelle', (durum) => {
        global.PHOTO_MODE_SERVER = durum;
        console.log(`📸 Sunucu Foto Modu Güncellendi: ${durum ? 'AÇIK' : 'KAPALI'}`);
    });

    // 🔄 SUNUCU YENİDEN BAŞLATMA İSTEĞİ
    clientSocket.on('server-restart-request', () => {
        console.log("♻️ Kullanıcı isteğiyle sunucu yeniden başlatılıyor...");

        // Tüm client'lara bildir
        io.emit('durum', { mesaj: '♻️ Oyun yeniden başlatılıyor...' });

        setTimeout(() => {
            // Spawn new process
            const subprocess = spawn(process.argv[0], process.argv.slice(1), {
                detached: true,
                stdio: 'ignore'
            });

            // Unref to allow parent to exit independently
            subprocess.unref();

            console.log("👋 Görüşürüz! (Process Exit)");
            process.exit(0);
        }, 1000); // 1 saniye bekle ki mesaj gitsin
    });



    clientSocket.on('disconnect', () => {
        console.log('Kullanıcı ayrıldı:', clientSocket.id);
        aktifKullaniciSayisi--;
        io.emit('aktifSayiGuncelle', aktifKullaniciSayisi);

        const tiktokConnection = aktifTikTokBaglantilari.get(clientSocket.id);
        if (tiktokConnection) {
            tiktokConnection.disconnect();
            aktifTikTokBaglantilari.delete(clientSocket.id);
            console.log('TikTok bağlantısı kapatıldı');
        }
    });
});

// ─────────────────────────────────────────────────
// API ROUTES
// ─────────────────────────────────────────────────

let FALLBACK_GIFTS = [];
try {
    if (fs.existsSync('gifts.json')) {
        FALLBACK_GIFTS = JSON.parse(fs.readFileSync('gifts.json', 'utf8'));
        console.log(`🎁 ${FALLBACK_GIFTS.length} adet yedek hediye yüklendi.`);
    } else {
        console.warn('⚠️ gifts.json bulunamadı, fallback listesi boş!');
    }
} catch (e) {
    console.error('❌ gifts.json okuma hatası:', e);
}

app.get('/tiktok/gifts', async (req, res) => {
    try {
        const dummyUser = 'tiktok';
        const tiktokLiveConnection = new WebcastPushConnection(dummyUser);

        let giftsToSend = [];

        try {
            await tiktokLiveConnection.fetchRoomId().catch(() => { });

            if (typeof tiktokLiveConnection.fetchAvailableGifts === 'function') {
                const gifts = await tiktokLiveConnection.fetchAvailableGifts();
                if (gifts && gifts.length > 0) {
                    giftsToSend = gifts.map(g => ({
                        giftName: g.name,
                        diamondCount: g.diamond_count,
                        image: g.icon?.url_list?.[0] || '',
                        giftId: g.id
                    }));
                    console.log(`✅ TikTok'tan ${giftsToSend.length} adet güncel hediye çekildi.`);
                }
            }
        } catch (e) {
            console.warn('⚠️ TikTok canlı listesi alınamadı, yerel listeye dönülüyor:', e.message);
        }

        if (giftsToSend.length === 0) {
            console.log('ℹ️ Yerel hediye listesi (gifts.json) gönderiliyor.');
            giftsToSend = FALLBACK_GIFTS;
        }

        const proxiedGifts = giftsToSend.map(g => ({
            ...g,
            image: g.image ? `/api/proxy-image?url=${encodeURIComponent(g.image)}` : ''
        }));

        res.json(proxiedGifts);

    } catch (err) {
        console.error('❌ Hediye listesi genel hatası:', err.message);
        const proxiedFallback = FALLBACK_GIFTS.map(g => ({
            ...g,
            image: g.image ? `/api/proxy-image?url=${encodeURIComponent(g.image)}` : ''
        }));
        res.json(proxiedFallback);
    }
});

app.get('/api/tiktok/user/:username', async (req, res) => {
    // TikWM kaldırıldı - bu endpoint artık kullanılmıyor
    res.status(503).json({ error: 'TikWM servisi kaldırıldı' });
});

// Image Proxy (Puppeteer destekli)
app.get('/api/proxy-image', (req, res) => {
    imageService.getImage(req.query.url, res);
});

// 🖼️ TikWM Avatar API (Rate limit korumalı, orijinal kalite)
app.get('/api/tikwm/user/:username', async (req, res) => {
    const username = req.params.username.replace('@', '');
    try {
        const result = await tikwmService.getUserInfo(username);
        if (result && result.avatar) {
            return res.json({
                username,
                avatar: result.avatar,
                displayName: result.displayName || username
            });
        }
        res.status(404).json({ error: 'User not found on TikWM' });
    } catch (err) {
        console.error(`❌ TikWM API hatası (${username}):`, err.message);
        res.status(500).json({ error: err.message });
    }
});


// ─────────────────────────────────────────────────
// 🏆 KALICI BAĞIŞÇI SİSTEMİ (JSON File-Based)
// ─────────────────────────────────────────────────

class LeaderboardService {
    constructor() {
        this.dataFile = path.join(__dirname, 'donors.json');
        this.donors = new Map();
        this.loadFromFile();
        console.log('🏆 LeaderboardService başlatıldı (Kalıcı JSON Depolama)');
    }

    loadFromFile() {
        try {
            if (fs.existsSync(this.dataFile)) {
                const data = JSON.parse(fs.readFileSync(this.dataFile, 'utf8'));
                this.donors = new Map(Object.entries(data));
                console.log(`📂 ${this.donors.size} bağışçı dosyadan yüklendi`);
            }
        } catch (error) {
            console.error('⚠️ Dosya yükleme hatası:', error.message);
            this.donors = new Map();
        }
    }

    saveToFile() {
        try {
            const data = Object.fromEntries(this.donors);
            fs.writeFileSync(this.dataFile, JSON.stringify(data, null, 2), 'utf8');
        } catch (error) {
            console.error('⚠️ Dosya kayıt hatası:', error.message);
        }
    }

    async updateStreamer(username, avatarUrl, displayName) {
        console.log(`📺 Yayıncı: ${username} (Avatar: ${avatarUrl ? 'OK' : 'Yok'})`);
    }

    async logDonation(streamerUsername, viewerUsername, viewerDisplayName, viewerAvatar, giftName, giftCount, totalCoins) {
        const existing = this.donors.get(viewerUsername) || {
            username: viewerUsername,
            displayName: viewerDisplayName,
            avatar: viewerAvatar,
            coins: 0,
            lastGift: null
        };

        existing.coins += totalCoins;
        existing.displayName = viewerDisplayName || existing.displayName;
        existing.avatar = viewerAvatar || existing.avatar;
        existing.lastGift = {
            name: giftName,
            count: giftCount,
            coins: totalCoins,
            timestamp: Date.now()
        };

        this.donors.set(viewerUsername, existing);

        if (this.donors.size % 10 === 0 || totalCoins >= 100) {
            this.saveToFile();
        }

        console.log(`📝 Bağış kaydedildi: ${viewerUsername} +${totalCoins} jeton (Toplam: ${existing.coins})`);
        return true;
    }

    forceSave() {
        this.saveToFile();
        console.log('💾 Veriler dosyaya kaydedildi');
    }

    getDonorLeaderboard() {
        const donors = Array.from(this.donors.values());
        donors.sort((a, b) => b.coins - a.coins);

        return donors.map((donor, index) => ({
            rank: index + 1,
            username: donor.username,
            displayName: donor.displayName || donor.username,
            avatar: donor.avatar,
            coins: donor.coins
        }));
    }

    clearSession() {
        this.donors.clear();
        this.saveToFile();
        console.log('🗑️ Bağışçı listesi temizlendi ve dosya güncellendi');
        return true;
    }

    getStats() {
        const donors = Array.from(this.donors.values());
        return {
            totalDonors: donors.length,
            totalCoins: donors.reduce((sum, d) => sum + d.coins, 0)
        };
    }
}

const leaderboardService = new LeaderboardService();

process.on('SIGINT', () => {
    console.log('\n🛑 Sunucu kapatılıyor...');
    leaderboardService.forceSave();
    process.exit(0);
});

process.on('SIGTERM', () => {
    leaderboardService.forceSave();
    process.exit(0);
});

// ─────────────────────────────────────────────────
// 🏆 LEADERBOARD API ENDPOINTS
// ─────────────────────────────────────────────────

app.get('/api/leaderboard/donors', (req, res) => {
    try {
        const donors = leaderboardService.getDonorLeaderboard();
        const stats = leaderboardService.getStats();

        res.json({
            updatedAt: new Date(),
            totalDonors: stats.totalDonors,
            totalCoins: stats.totalCoins,
            data: donors
        });
    } catch (error) {
        console.error('Leaderboard Error:', error);
        res.status(500).json({ error: error.message });
    }
});

app.post('/api/leaderboard/clear', (req, res) => {
    try {
        leaderboardService.clearSession();
        res.json({ success: true, message: 'Liste temizlendi' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ─────────────────────────────────────────────────
// START SERVER
// ─────────────────────────────────────────────────

server.listen(CONFIG.PORT, () => {
    console.log(`\n🚀 Sunucu başlatıldı: http://localhost:${CONFIG.PORT}`);
    console.log(`📁 Avatarlar: /avatars/ klasöründe saklanacak`);
    console.log(`🔌 Socket.IO: ws://localhost:${CONFIG.PORT}/socket.io/`);
    console.log(`🎮 Game UI: http://localhost:${CONFIG.PORT}/index.html`);
    console.log(`\n🎯 TikWM ile orijinal kalite avatar çekimi aktif!`);
});
