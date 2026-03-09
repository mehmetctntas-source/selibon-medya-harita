// =====================================================
// 🎮 GAME.JS - Türkiye Fetih Haritası v5
// 🏆 + Merkezi Yayıncı Sıralama Sistemi
// =====================================================

let currentUser = null;
let claimedProvinces = {};
let claimOrder = 0;
let isShiftDown = false;
let userColors = {};
let colorIndex = 0;

let takimlar = {};
let haritaHakimi = null;
let geriSayimTimer = null;
let isPaused = false;
let kalanSure = 30;
let globalLikeCount = 0;

// AKTİF INTERVAL TAKİBİ - Her kullanıcı için tek interval
let activeIntervals = {};
let followedUsers = new Set(); // ✅ Takip edenleri hafızada tut (Session bazlı)

let SPECIAL_STARTS = JSON.parse(localStorage.getItem('specialStarts')) || {};
let SHIELD_GIFTS = JSON.parse(localStorage.getItem('kalkanHediyeleri')) || {};
let ATTACK_GIFTS = JSON.parse(localStorage.getItem('saldiriHediyeleri')) || {};
let SCORE_GIFTS_RAW = JSON.parse(localStorage.getItem('ozelHediyeler')) || { "Money Gun": 6, "Galaxy": 12 };
// ✅ ESKİ FORMAT MİGRASYONU: {name: power} → {name: {power, diamondCount}}
let SCORE_GIFTS = {};
Object.keys(SCORE_GIFTS_RAW).forEach(key => {
    if (typeof SCORE_GIFTS_RAW[key] === 'number') {
        // Eski format: sayı → yeni format obje
        SCORE_GIFTS[key] = { power: SCORE_GIFTS_RAW[key], diamondCount: 0 };
    } else if (typeof SCORE_GIFTS_RAW[key] === 'object' && SCORE_GIFTS_RAW[key] !== null) {
        SCORE_GIFTS[key] = SCORE_GIFTS_RAW[key];
    }
});
// Migration sonrası kaydet
localStorage.setItem('ozelHediyeler', JSON.stringify(SCORE_GIFTS));
let LIKE_CONFIG = JSON.parse(localStorage.getItem('likeConfig')) || { targetLikes: 500, power: 2 };

// AYARLAR
// ------------------------------------
let GAME_CONFIG = JSON.parse(localStorage.getItem('gameConfig')) || {
    countdownDuration: 30,
    yarismaSuresi: 60 // Hükümdarlık yarışması süresi (saniye)
};

// 📸 FOTOĞRAFLI MOD (Varsayılan: true)
let PHOTO_MODE = JSON.parse(localStorage.getItem('photoMode')) !== false;

// ------------------------------------
let FOLLOW_CONFIG = JSON.parse(localStorage.getItem('followConfig')) || { enabled: false, power: 1 };
let SHOW_BORDERS = JSON.parse(localStorage.getItem('showBorders')) !== false; // Varsayılan: true (açık)
let SHOW_NAMES = JSON.parse(localStorage.getItem('showNames')) !== false; // Varsayılan: true (açık) - İsimleri göster/gizle

// 🌍 HARİTA TOGGLE (Türkiye / Dünya)
let currentMapType = localStorage.getItem('currentMapType') || 'turkey'; // 'turkey' veya 'world'
let WORLD_PATHS = null; // map_paths.json'dan yüklenecek

let hukumdarlar = JSON.parse(localStorage.getItem('hukumdarListesi')) || [];
let avatarCache = {};  // ← BURASI ZATEN VAR
let yarismaAktif = false; // ⚔️ Yarışma sırasında toprak verme devre dışı
let hakimiyetKuyrukta = []; // 🤴 Yarışma varken sıraya alınan hakimiyet (Dizi)
let actionQueue = []; // ⏳ Yarışma sırasında bekleyen işlemler (Hediye, Like, Takip)

// ─────────────────────────────────────────────────
// 🗺️ HARİTA ZOOM & PAN SİSTEMİ
// ─────────────────────────────────────────────────
let mapZoom = {
    scale: 1,
    translateX: 0,
    translateY: 0,
    isPanning: false,
    startX: 0,
    startY: 0,
    lastTranslateX: 0,
    lastTranslateY: 0,
    minScale: 0.5,
    maxScale: 4,
    defaultViewBox: "10 -55 1100 680"
};

// 🌍 HARİTA YÜKLEME & TOGGLE FONKSİYONLARI
// ─────────────────────────────────────────────────

// Dünya haritası verilerini yükle
async function loadWorldMap() {
    if (WORLD_PATHS) return WORLD_PATHS;
    try {
        const response = await fetch('map_paths.json');
        const data = await response.json();
        // Gerçek ülkeleri filtrele (pattern, theme, path, alt bölgeler hariç)
        const filtered = {};
        const excludePatterns = ['pattern', 'theme_', 'path'];
        const excludeSuffixes = ['_CA'];
        const excludeExact = ['Northern_Ireland', 'Wales', 'Scotland', 'England', 'Yukon_CA', 'Prince_Edward_Island_CA', 'New_Brunswick_CA', 'Ontario_CA', 'British_Columbia_CA', 'Alberta_CA', 'Saskatchewan_CA', 'Manitoba_CA'];
        Object.entries(data).forEach(([key, value]) => {
            const shouldExclude = excludePatterns.some(p => key.startsWith(p)) ||
                excludeSuffixes.some(s => key.endsWith(s)) ||
                excludeExact.includes(key);
            if (!shouldExclude) {
                filtered[key] = value;
            }
        });
        WORLD_PATHS = filtered;
        console.log(`🌍 Dünya haritası yüklendi: ${Object.keys(WORLD_PATHS).length} ülke`);
        return WORLD_PATHS;
    } catch (error) {
        console.error('Dünya haritası yüklenemedi:', error);
        return null;
    }
}

// Aktif haritanın path verilerini döndür
function getActivePaths() {
    if (currentMapType === 'world' && WORLD_PATHS) {
        return WORLD_PATHS;
    }
    return IL_PATHS;
}

// Harita tipini değiştir
async function toggleMapType() {
    const newType = currentMapType === 'turkey' ? 'world' : 'turkey';

    if (newType === 'world' && !WORLD_PATHS) {
        await loadWorldMap();
        if (!WORLD_PATHS) {
            alert('Dünya haritası yüklenemedi!');
            document.getElementById('mapToggle').checked = false;
            return;
        }
    }

    currentMapType = newType;
    localStorage.setItem('currentMapType', currentMapType);

    // Oyun durumunu sıfırla
    resetAllProvinces();

    // SVG'yi temizle ve yeniden çiz
    const group = document.getElementById('provinces-group');
    if (group) group.innerHTML = '';

    // ViewBox güncelle
    const svg = document.getElementById('turkey-map');
    if (svg) {
        if (currentMapType === 'world') {
            mapZoom.defaultViewBox = "-20 60 1050 500";
        } else {
            mapZoom.defaultViewBox = "10 -55 1100 680";
        }
        svg.setAttribute('viewBox', mapZoom.defaultViewBox);
    }

    // Zoom/pan sıfırla
    mapZoom.scale = 1;
    mapZoom.translateX = 0;
    mapZoom.translateY = 0;

    // Haritayı yeniden çiz
    renderProvinces();

    console.log(`🗺️ Harita değiştirildi: ${currentMapType === 'world' ? 'Dünya' : 'Türkiye'}`);
}

// 🚫 BLOCKED USERS (Session Storage)
// 🚫 BLOCKED USERS (Local Storage for persistence)
let blockedUsers = new Set(JSON.parse(localStorage.getItem('blockedUsers')) || []);

// ─────────────────────────────────────────────────
// BOTTOM LEADERBOARD & ADMIN TOOLS
// ─────────────────────────────────────────────────

let selectedAdminUser = null;

function renderBottomLeaderboard() {
    const container = document.getElementById('bottom-leaderboard');
    if (!container) return;

    // Calculate land counts from current claimedProvinces
    const userLandCounts = {};
    Object.values(claimedProvinces).forEach(p => {
        userLandCounts[p.username] = (userLandCounts[p.username] || 0) + 1;
    });

    // Convert to array and sort
    const sortedUsers = Object.keys(userLandCounts)
        .map(username => ({
            username: username,
            count: userLandCounts[username],
            avatar: getAvatarForUser(username) // Helper needed or use cache
        }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 10); // Top 10

    if (sortedUsers.length === 0) {
        container.style.display = 'none';
        return;
    }

    container.style.display = 'flex';
    container.innerHTML = sortedUsers.map((u, index) => `
        <div class="bottom-user-card" onclick="openAdminModal('${u.username}', event)">
            <div class="bottom-rank">${index + 1}</div>
            <img src="${u.avatar || 'https://i.pravatar.cc/150'}" class="bottom-avatar" onerror="this.src='https://i.pravatar.cc/150'">
            <div class="bottom-info">
                <span class="bottom-name">${u.username}</span>
                <span class="bottom-lands">${u.count} Toprak</span>
            </div>
        </div>
    `).join('');
}

function getAvatarForUser(username, useLowRes = true) {
    if (avatarCache[username]) {
        return useLowRes ? avatarCache[username].lowRes : avatarCache[username].highRes;
    }
    if (takimlar[username]) {
        return takimlar[username].avatar; // Takımlarda genelde harita (high) tutulur
    }

    // İllerde ara
    for (const key in claimedProvinces) {
        if (claimedProvinces[key].username === username) {
            return claimedProvinces[key].avatar;
        }
    }
    return null;
}

function openAdminModal(username, event) {
    selectedAdminUser = username;
    const modal = document.getElementById('user-admin-modal');
    if (!modal) return;

    // Populate info
    document.getElementById('admin-user-name').innerText = username;

    // Count lands
    let count = 0;
    Object.values(claimedProvinces).forEach(p => {
        if (p.username === username) count++;
    });
    document.getElementById('admin-user-lands').innerText = `Toprak: ${count}`;

    // Avatar
    const avatar = getAvatarForUser(username);
    document.getElementById('admin-user-avatar').src = avatar || 'https://i.pravatar.cc/150';

    modal.style.display = 'flex';

    // Position modal relative to clicked card
    if (event && event.currentTarget) {
        const rect = event.currentTarget.getBoundingClientRect();
        const modalWidth = 300; // Expected approximate width
        const modalHeight = 350; // Expected approximate height

        // Center horizontally on the card
        let left = rect.left + (rect.width / 2) - (modalWidth / 2);

        // Clamp to screen bounds
        if (left < 10) left = 10;
        if (left + modalWidth > window.innerWidth - 10) left = window.innerWidth - modalWidth - 10;

        // Position ABOVE the card (bottom bar is at bottom)
        let top = rect.top - modalHeight + 50;
        if (top < 10) top = 10; // Don't go off top

        // Reset transform since we are manually positioning
        modal.style.transform = 'none';
        modal.style.top = `${top}px`;
        modal.style.left = `${left}px`;
    }
}

function closeAdminModal() {
    const modal = document.getElementById('user-admin-modal');
    if (modal) modal.style.display = 'none';
    selectedAdminUser = null;
}

function adminBlockUser() {
    if (!selectedAdminUser) return;

    // Capture user to local var to prevent scope issues
    const targetUser = selectedAdminUser;

    if (confirm(`🚫 ${targetUser} kullanıcısını engellemek istediğinize emin misiniz? Tüm toprakları silinecek ve oturum boyunca yeni toprak alamayacak.`)) {
        // 1. Add to blocked set (Local Storage)
        blockedUsers.add(targetUser);
        localStorage.setItem('blockedUsers', JSON.stringify([...blockedUsers]));

        // 2. Clear user's lands using proper visual cleanup
        const provincesToRemove = [];
        Object.entries(claimedProvinces).forEach(([key, val]) => {
            if (val.username === targetUser) {
                provincesToRemove.push(key);
            }
        });

        // 3. Remove provinces with full visual cleanup (photos, clipPaths, wrappers)
        provincesToRemove.forEach(p => {
            const safeId = getSafeId(p);
            clearProvinceVisuals(p, safeId);
            delete claimedProvinces[p];
        });
        localStorage.setItem('claimedProvinces', JSON.stringify(claimedProvinces));

        // 4. Remove from takimlar (team data)
        if (takimlar[targetUser]) {
            delete takimlar[targetUser];
        }

        // 5. Update borders, ticker, watermark
        updateAllBorders();
        updateLeadersTicker();
        updateWatermarkVisibility();
        updateMapBordersState();
        renderBottomLeaderboard();

        showToast(`🚫 ${targetUser} engellendi ve toprakları silindi.`);
        closeAdminModal();
    }
}

// 🎁 ADMIN: OYUN MOTORUNU KULLAN (DÜZELTİLDİ)
async function adminAddLands() {
    if (!selectedAdminUser) return;

    const countInput = document.getElementById('admin-land-input');
    const count = parseInt(countInput.value);

    if (isNaN(count) || count <= 0) {
        showToast("⚠️ Geçerli bir miktar girin.");
        return;
    }

    // Mevcut avatarı bul
    const avatar = getAvatarForUser(selectedAdminUser);
    const targetUser = selectedAdminUser;

    showToast(`⚙️ ${targetUser} için ${count} güç işleniyor...`);
    closeAdminModal();

    // Oyun motoruna devret (Sanki beğeni/hediye gelmiş gibi)
    // uniqueId, nickname, mapPower, shieldDamage, avatarUrl
    await oyunMotoru(targetUser, targetUser, count, 0, avatar);
}

// Update Render Loop
setInterval(renderBottomLeaderboard, 1000); // Update every second


// ─────────────────────────────────────────────────
// 🏆 MERKEZİ SIRALAMA SİSTEMİ - BUFFER VE API
// ─────────────────────────────────────────────────

let leaderboardBuffer = JSON.parse(localStorage.getItem('leaderboardBuffer')) || {
    coins: 0,
    periodStart: null,
    streamerUsername: null,
    streamerAvatar: null
};

let leaderboardCache = {
    daily: [],
    weekly: [],
    monthly: [],
    lastUpdate: null
};

// 1 dakikada bir sıralama güncelle
const LEADERBOARD_SUBMIT_INTERVAL = 1 * 60 * 1000; // 1 dakika

let lastSubmitMinute = -1;

// Global Zamanlayıcı Kontrolü (Her Dakika) - Sessiz güncelleme
setInterval(async () => {
    const now = new Date();
    const minutes = now.getMinutes();

    // Her dakika tetikle
    if (lastSubmitMinute !== minutes) {
        lastSubmitMinute = minutes;

        // Backend'in veriyi işlemesi için 3 saniye bekle
        console.log(`⏰ 1 Dakika doldu. Veriler güncelleniyor...`);

        setTimeout(async () => {
            console.log('🔄 Veriler sunucudan çekiliyor...');

            // Bağışçıları Güncelle (sessiz)
            await fetchGlobalLeaderboard();
            updateGlobalLeaderboardUI('session');
        }, 3000);
    }
}, 1000);



// Jeton gönderim (KALDIRILDI)
async function submitLeaderboardCoins() {
    // Deprecated
}

// ─────────────────────────────────────────────────
// BUFFER & SUBMIT (KALDIRILDI - ANLIK LOGLAMA YAPILIYOR)
// ─────────────────────────────────────────────────
function addToLeaderboardBuffer(coins) {
    // Deprecated - bot.js artık anlık logluyor
}

// Bağışçı sıralamasını getir (Local/Session)
async function fetchGlobalLeaderboard() {
    try {
        const response = await fetch(`${API_URL}/api/leaderboard/donors`);
        if (response.ok) {
            const data = await response.json();
            leaderboardCache.donors = data.data || [];
            leaderboardCache.totalDonors = data.totalDonors || 0;
            leaderboardCache.totalCoins = data.totalCoins || 0;
            leaderboardCache.lastUpdate = new Date();
            console.log(`🏆 Bağışçı listesi güncellendi: ${leaderboardCache.donors.length} kişi, ${leaderboardCache.totalCoins} jeton`);

            // Eğer sidebar açıksa UI güncelle
            const sidebar = document.getElementById('sidebar-bagiscilar');
            if (sidebar && sidebar.style.display !== 'none') {
                updateGlobalLeaderboardUI();
            }
            return data;
        }
    } catch (error) {
        console.error('❌ Sıralama çekme hatası:', error.message);
    }
    return null;
}




// Sıralama panelini güncelle (Session/Local)
function updateGlobalLeaderboardUI() {
    const container = document.getElementById('global-leaderboard-list');
    if (!container) return;

    // Veri
    const data = leaderboardCache.donors || [];
    const totalCoins = leaderboardCache.totalCoins || 0;

    if (data.length === 0) {
        container.innerHTML = '<div style="text-align: center; color: var(--text-secondary); padding: 30px;">🎁 Henüz bağış yok<br><span style="font-size: 0.8em;">Bu yayın oturumundaki bağışlar burada görünecek</span></div>';
        return;
    }

    // Toplam jeton göstergesi
    let html = `<div style="text-align: center; padding: 10px; margin-bottom: 10px; background: linear-gradient(135deg, rgba(79,195,247,0.2), rgba(255,215,0,0.2)); border-radius: 10px;">
        <div style="font-size: 0.9em; color: var(--text-secondary);">Bu Yayında Toplam</div>
        <div style="font-size: 1.5em; font-weight: bold; color: #4fc3f7;">💎 ${totalCoins.toLocaleString()} Jeton</div>
    </div>`;

    html += data.slice(0, 99).map((item, index) => {
        const medal = index === 0 ? '🥇' : index === 1 ? '🥈' : index === 2 ? '🥉' : `${index + 1}.`;
        const rowClass = index < 3 ? 'top-3' : '';
        const avatarHtml = item.avatar
            ? `<img src="${item.avatar}" style="width: 40px; height: 40px; border-radius: 50%; object-fit: cover;" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex'">
               <div style="display: none; width: 40px; height: 40px; border-radius: 50%; background: #333; color: #fff; align-items: center; justify-content: center; font-size: 20px;">👤</div>`
            : `<div style="display: flex; width: 40px; height: 40px; border-radius: 50%; background: #333; color: #fff; align-items: center; justify-content: center; font-size: 20px;">👤</div>`;

        return `
            <div class="leaderboard-row ${rowClass}" style="display: flex; align-items: center; gap: 12px; padding: 12px; margin: 6px 0; background: rgba(255,255,255,0.05); border-radius: 10px; ${index < 3 ? 'border: 1px solid rgba(255,215,0,0.3);' : ''}">
                <span style="font-size: 1.2em; min-width: 35px;">${medal}</span>
                ${avatarHtml}
                <div style="flex: 1; min-width: 0;">
                    <div style="font-weight: bold; color: ${index < 3 ? '#ffd700' : 'white'}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">@${item.username}</div>
                    <div style="font-size: 0.85em; color: var(--text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${item.displayName || item.username}</div>
                </div>
                <div style="font-weight: bold; color: #4fc3f7; font-size: 1.1em; flex-shrink: 0;">💎 ${item.coins.toLocaleString()}</div>
            </div>
        `;
    }).join('');

    container.innerHTML = html;
}


// Sıralama modalını aç
async function openGlobalLeaderboard() {
    const modal = document.getElementById('global-leaderboard-modal');
    if (!modal) return;

    modal.style.display = 'flex';

    // Timer Başlat
    updateLeaderboardTimers(); // İlk güncelleme
    if (leaderboardTimerInterval) clearInterval(leaderboardTimerInterval);
    leaderboardTimerInterval = setInterval(updateLeaderboardTimers, 1000);

    // Veriyi çek ve göster
    await fetchGlobalLeaderboard();
    updateGlobalLeaderboardUI('daily');

    // Aktif sekmeyi ayarla
    document.querySelectorAll('.leaderboard-tab').forEach(tab => tab.classList.remove('active'));
    document.querySelector('.leaderboard-tab[data-period="daily"]')?.classList.add('active');
}

// Sıralama modalını kapat
function closeGlobalLeaderboard() {
    const modal = document.getElementById('global-leaderboard-modal');
    if (modal) modal.style.display = 'none';
    if (leaderboardTimerInterval) {
        clearInterval(leaderboardTimerInterval);
        leaderboardTimerInterval = null;
    }
}

// Sekme değiştir
function switchLeaderboardTab(period) {
    document.querySelectorAll('.leaderboard-tab').forEach(tab => tab.classList.remove('active'));
    document.querySelector(`.leaderboard-tab[data-period="${period}"]`)?.classList.add('active');
    updateGlobalLeaderboardUI(period);

    // Timer sync
    const timerContainer = document.getElementById('period-timer-container');
    if (timerContainer) timerContainer.setAttribute('data-period', period);
    updateLeaderboardTimers();
}



// ✅ DÜZELTİLMİŞ - Basit cache temizleme
// ✅ DÜZELTİLMİŞ - AKILLI Cache Temizleme
// ✅ AKILLI Cache Temizleme (Sadece kötüleri siler)
// ✅ BACKGROUND UPDATE QUEUE (Damlalık Sistemi)
// Sistemi yormadan, eksik fotoğrafları tek tek tamamlar.
let updateQueue = [];

setInterval(async () => {
    if (updateQueue.length === 0) return;

    // Kuyruktan 1 kişi al
    const username = updateQueue.shift();
    console.log(`💧 Background Update: ${username} kontrol ediliyor... (Kalan kuyruk: ${updateQueue.length})`);

    try {
        const newUrl = await fetchHighQualityAvatar(username);

        if (newUrl) {
            console.log(`✨ ${username} fotoğrafı güncellendi!`);

            // 1. Cache güncelle
            avatarCache[username] = { highRes: newUrl, lowRes: newUrl };

            // 2. Takımlar güncelle
            if (takimlar[username]) takimlar[username].avatar = newUrl;

            // 3. Topraklar güncelle
            let updated = false;
            Object.values(claimedProvinces).forEach(p => {
                if (p.username === username) {
                    p.avatar = newUrl;
                    updated = true;
                }
            });

            // 4. Hükümdar güncelle
            let hukumdarlar = JSON.parse(localStorage.getItem('hukumdarListesi')) || [];
            hukumdarlar.forEach(h => {
                if (h.takim === username) h.avatar = newUrl;
            });
            localStorage.setItem('hukumdarListesi', JSON.stringify(hukumdarlar));

            // Kaydet ve Yansıt
            if (updated) {
                localStorage.setItem('claimedProvinces', JSON.stringify(claimedProvinces));
                updateAllBorders();
            }
            updateLeadersTicker();
        }
    } catch (e) {
        console.log(`⚠️ Update hatası (${username}):`, e);
    }
}, 4000); // 4 saniyede 1 işlem (Sistemi kitlemez)

// 🧹 AVATAR CACHE TEMİZLEME (Memory Leak Önlemi)
setInterval(() => {
    const MAX_CACHE_SIZE = 200;
    if (Object.keys(avatarCache).length > MAX_CACHE_SIZE) {
        // En eski 50 cache'i sil
        const keys = Object.keys(avatarCache).slice(0, 50);
        keys.forEach(k => delete avatarCache[k]);
        console.log(`🧹 Avatar cache temizlendi (${keys.length} silindi)`);
    }
}, 60000); // Her dakika kontrol

function queueMissingAvatars() {
    console.log("🔍 Eksik avatarlar taranıyor...");
    const added = new Set();

    // Topraklardaki eksikleri bul
    Object.values(claimedProvinces).forEach(p => {
        if (!p.avatar || p.avatar.includes('100x100')) {
            if (!added.has(p.username)) {
                updateQueue.push(p.username);
                added.add(p.username);
            }
        }
    });

    // Lider tablosundaki eksikleri bul
    const hukumdarlar = JSON.parse(localStorage.getItem('hukumdarListesi')) || [];
    hukumdarlar.forEach(h => {
        if (!h.avatar || h.avatar.includes('100x100')) {
            if (!added.has(h.takim)) {
                updateQueue.push(h.takim);
                added.add(h.takim);
            }
        }
    });

    console.log(`📋 Toplam ${updateQueue.length} kullanıcı güncelleme kuyruğuna alındı.`);
}

const COLOR_PALETTE = [
    '#e74c3c', '#3498db', '#2ecc71', '#f39c12', '#9b59b6',
    '#1abc9c', '#e67e22', '#34495e', '#16a085', '#27ae60',
    '#2980b9', '#8e44ad', '#f1c40f', '#e84393', '#00b894',
    '#fdcb6e', '#6c5ce7', '#a29bfe', '#fd79a8', '#55efc4'
];

const API_URL = 'http://localhost:3000';

const GIFT_TRANSLATOR = {
    "beni sev": "Heart Me", "gül": "Rose", "dondurma": "Ice Cream", "para tabancası": "Money Gun",
    "nazar boncuğu": "Evil Eye", "kalbin ellerde": "Hand Heart", "kalp işareti": "Hand Heart",
    "parmak kalp": "Finger Heart", "asa": "Scepter", "para yağmuru": "Money Rain", "kalkan": "Shield",
    "şapka": "Hat", "gözlük": "Glasses", "güneş gözlüğü": "Sunglasses", "yat": "Yacht",
    "spor araba": "Sports Car", "yarış arabası": "Race Car", "motosiklet": "Motorcycle",
    "jet uçağı": "Jet Plane", "özel jet": "Private Jet", "denizaltı": "Submarine",
    "dönme dolap": "Ferris Wheel", "atlı karınca": "Carousel", "aşk patlaması": "Love Bang",
    "kalp": "Heart", "kahve": "Coffee", "futbol": "Football", "nisan": "April",
    "kuğu": "Swan", "çiçekler": "Flowers", "parfüm": "Perfume", "bahçe cücesi": "Garden Gnome",
    "mikrofon": "Microphone", "el sallama": "Hand Wave", "lolipop": "Lollipop", "parti": "Party",
    "donat": "Doughnut", "aşk balonu": "Love Balloon", "küçük taç": "Little Crown",
    "kağıt turna": "Paper Crane", "konfeti": "Confetti", "doğum günü pastası": "Birthday Cake",
    "dilek şişesi": "Wishing Bottle", "plastik kalpler": "Plastic Hearts", "mishka ayı": "Mishka Bear",
    "video oyunu": "Video Game", "oyun kolu": "Gamepad", "uçurtma": "Kite", "kelebek": "Butterfly",
    "müzik notası": "Musical Note", "külah dondurma": "Cream Cone", "kaya": "Rock",
    "boks eldiveni": "Boxing Gloves", "ördek": "Duck", "fil": "Elephant", "balon": "Balloon",
    "mini hoparlör": "Mini Speaker", "kedi patisi": "Cat Paw", "elmas": "Diamond", "çikolata": "Chocolate",
    "bal": "Honey", "kolye": "Necklace", "hava gemisi": "Air Ship", "inci": "Pearl", "kale": "Castle",
    "tek boynuzlu at": "Unicorn", "çelenk": "Garland", "süper araba": "Super Car", "ejderha": "Dragon",
    "anka kuşu": "Phoenix", "aslan": "Lion", "yavru kedi leon": "Leon the Kitten", "aslan dansı": "Lion Dance",
    "tren": "Train", "seyahat": "Travel", "yolculuk": "Road Trip", "uçak": "Plane", "roket": "Rocket",
    "galaksi": "Galaxy", "gezegen": "Planet", "yıldızlararası": "Interstellar", "evren": "Universe",
    "meteor yağmuru": "Meteor Shower", "havai fişek": "Fireworks", "balina dalışı": "Whale Diving",
    "balina sam": "Sam The Whale", "fok ve balina": "Seal and Whale", "kale fantezisi": "Castle Fantasy",
    "rüya kalesi": "Dream Castle", "gizemli kale": "Mystic Castle", "şahin": "Falcon", "çay": "Tea",
    "kırmızı çay": "Red Tea", "yeşil çay": "Green Tea", "boba çayı": "Boba Tea", "meyve suyu": "Juice",
    "kokteyl": "Cocktail", "şampanya": "Champagne", "şerefe": "Cheers", "bira": "Beer",
    "acı biber": "Spicy Chili", "davul": "Drum", "gitar": "Guitar", "keman": "Violin", "piyano": "Piano",
    "saksafon": "Saxophone", "trompet": "Trumpet", "flüt": "Flute", "arp": "Harp", "dj gözlüğü": "DJ Glasses",
    "mikrofon standı": "Microphone Stand", "sahne": "Stage", "konser": "Concert", "spot ışığı": "Spotlight",
    "disko topu": "Disco Ball", "parti fişeği": "Party Popper", "balon buketi": "Balloon Bouquet",
    "çiçek buketi": "Flower Bouquet", "kırmızı güller": "Red Roses", "sarı güller": "Yellow Roses",
    "beyaz güller": "White Roses", "mavi güller": "Blue Roses", "pembe güller": "Pink Roses",
    "ayçiçeği": "Sunflower", "lale": "Tulip", "zambak": "Lily", "orkide": "Orchid", "papatya": "Daisy",
    "türk bayrağı": "Turkish Flag", "galoş": "Booties", "taç": "Crown", "yüzük": "Ring",
    "ayıcık": "Teddy Bear", "aşk patlaması": "Love Bang", "ateş": "Fire", "şenlik ateşi": "Bonfire",
    "kamp ateşi": "Campfire", "kalp atışı": "Heartbeat", "mektup": "Letter", "öpücük": "Kiss",
    "üniversal": "Universal", "bıyık": "Mustache"
};


const TIKTOK_GIFTS_LIST = ["Heart Me", "Money Gun", "Rose", "TikTok", "Ice Cream", "Hand Heart", "Finger Heart", "Evil Eye", "Scepter", "Money Rain", "Shield", "Hat", "Cap", "Glasses", "Sunglasses", "Universal", "Mustache", "Galaxy", "Lion", "Dragon", "Sports Car", "Yacht", "Jet Plane", "Air Ship", "Airplane", "April", "Balloon", "Balloon Bouquet", "Beer", "Birthday Cake", "Blue Roses", "Boba Tea", "Bonfire", "Booties", "Boxing Gloves", "Butterfly", "Campfire", "Carousel", "Castle", "Castle Fantasy", "Cat Paw", "Champagne", "Cheers", "Chocolate", "Cocktail", "Coffee", "Concert", "Confetti", "Cooper", "Corgi", "Cream Cone", "Crown", "Daisy", "Diamond", "Disco Ball", "DJ", "DJ Glasses", "Donut", "Doughnut", "Dream Castle", "Drum", "Duck", "Elephant", "Falcon", "Ferris Wheel", "Fire", "Fireworks", "Flower Bouquet", "Flowers", "Flute", "Football", "Gamepad", "Garden Gnome", "Garland", "GG", "Good Game", "Green Tea", "Guitar", "Hand Wave", "Harp", "Heart", "Heartbeat", "Honey", "Interstellar", "Juice", "Kebab", "Kiss", "Kite", "Leon the Kitten", "Letter", "Lightning", "Lily", "Lion Dance", "Little Crown", "Lollipop", "Love Balloon", "Love Bang", "Meteor Shower", "Microphone", "Microphone Stand", "Mini Speaker", "Mishka Bear", "Motorcycle", "Musical Note", "Mystic Castle", "Necklace", "Orchid", "Origami", "Panda", "Paper Crane", "Party", "Party Popper", "Pearl", "Pegasus", "Perfume", "Phoenix", "Piano", "Pink Roses", "Pizza", "Plane", "Planet", "Plastic Hearts", "Private Jet", "Race Car", "Red Roses", "Red Tea", "Ring", "Road Trip", "Rock", "Rocket", "Rosa", "Sam The Whale", "Saxophone", "Seal and Whale", "Simit", "Spicy Chili", "Spotlight", "Stage", "Submarine", "Summer", "Sunflower", "Super Car", "Swan", "Tea", "Teddy Bear", "Train", "Travel", "Trumpet", "Tulip", "Turkish Flag", "Unicorn", "Universe", "Video Game", "Violin", "Weights", "Whale Diving", "White Roses", "Wishing Bottle", "Yellow Roses", "Zeus"];

function optimizeAvatarUrl(url) {
    if (!url) return url;

    let cleanUrl = url;

    // Çözünürlüğü 720x720 yap (1080 çok ağır, 100 çok küçük)
    cleanUrl = cleanUrl.replace(/100x100/g, '720x720');
    cleanUrl = cleanUrl.replace(/1080x1080/g, '720x720');

    // Direkt URL döndür (Proxy'ye gerek yok - TikTok CDN'i çoğu durumda çalışıyor)
    return cleanUrl;
}


// ─────────────────────────────────────────────────
// AVATAR RETRY LOGIC
// ─────────────────────────────────────────────────
let avatarRetryAttempts = {};

function retryAvatar(username, currentUrl) {
    // Eğer zaten placeholder ise veya retry limitine ulaşıldıysa placeholder dön
    if (currentUrl.includes('pravatar') || (avatarRetryAttempts[username] || 0) > 3) {
        return 'https://i.pravatar.cc/150';
    }

    avatarRetryAttempts[username] = (avatarRetryAttempts[username] || 0) + 1;

    console.log(`🔄 Avatar retry for ${username} (Attempt ${avatarRetryAttempts[username]})`);

    // Arkaplanda yeni avatar çekmeye çalış
    fetchHighQualityAvatar(username).then(newUrl => {
        if (newUrl && newUrl !== currentUrl) {
            console.log(`✅ Avatar recovered for ${username}: ${newUrl}`);

            // Cache güncelle
            avatarCache[username] = { highRes: newUrl, lowRes: newUrl };

            // Tüm resimleri güncelle (Ticker, Sidebar, Map vs)
            const allImages = document.querySelectorAll(`img[alt="${username}"]`);
            allImages.forEach(img => {
                img.src = newUrl;
            });

            // Localstorage güncelle (Hükümdarlar listesi için)
            let hukumdarlar = JSON.parse(localStorage.getItem('hukumdarListesi')) || [];
            let updated = false;
            hukumdarlar.forEach(h => {
                if (h.takim === username) {
                    h.avatar = newUrl;
                    updated = true;
                }
            });
            if (updated) {
                localStorage.setItem('hukumdarListesi', JSON.stringify(hukumdarlar));
            }
        }
    });

    // Anlık olarak placeholder dön, fetchHighQualityAvatar tamamlanınca asıl resim güncellenecek
    return 'https://i.pravatar.cc/150';
}

// ═════════════════════════════════════════════════
// AVATAR SİSTEMİ - YENİ & TEMİZ
// ═════════════════════════════════════════════════

function getAvatarFromData(userData) {
    // WebSocket'ten gelen tüm avatar alanlarını kontrol et
    return userData.profilePictureLarge ||
        userData.avatarLarger ||
        userData.profilePicture ||
        userData.avatarMedium ||
        userData.profilePictureUrl ||
        null;
}

// ─────────────────────────────────────────────────
// AVATAR FETCHING LOGIC
// ─────────────────────────────────────────────────

async function fetchHighQualityAvatar(input) {
    if (avatarCache[input]) {
        const cached = avatarCache[input];
        return typeof cached === 'object' ? cached.highRes : cached;
    }

    let rawUrl = null;
    let cacheKey = input;

    // Girdi işlemleri
    if (!input) {
        return null;
    } else if (typeof input === 'string' && input.includes('http')) {
        // Eğer input zaten bir URL ise direkt kullan
        rawUrl = input;
    }

    if (rawUrl) {
        avatarCache[cacheKey] = { highRes: rawUrl, lowRes: rawUrl };
        return rawUrl;
    }

    // Hiçbir şey bulunamazsa null dön
    return null;
}


// ─────────────────────────────────────────────────
// INITIALIZATION
// ─────────────────────────────────────────────────

function init() {
    renderProvinces();
    updateLeadersTicker();
    connectWebSocket();
    setupKeyboardListeners();
    initSettingsInputs();
    setupTooltip();
    updateWatermarkVisibility();
    updateMapBordersState(); // Başlangıçta sınırları ayarla

    sanitizeLocalStorage(); // ✅ DİCEBEAR TEMİZLİĞİ
    queueMissingAvatars();  // ✅ EKSİK FOTOĞRAFLARI KUYRUĞA AL
    setInterval(updateLeadersTicker, 2000);

    // 🌍 Kayıtlı harita durumunu yükle
    initMapToggle();
}

// 🌍 Harita toggle başlangıç durumunu ayarla
async function initMapToggle() {
    const toggle = document.getElementById('mapToggle');
    if (currentMapType === 'world') {
        if (toggle) toggle.checked = true;
        await loadWorldMap();
        if (WORLD_PATHS) {
            const group = document.getElementById('provinces-group');
            if (group) group.innerHTML = '';
            const svg = document.getElementById('turkey-map');
            if (svg) {
                mapZoom.defaultViewBox = "-20 60 1050 500";
                svg.setAttribute('viewBox', mapZoom.defaultViewBox);
            }
            renderProvinces();
        } else {
            // Yüklenemediyse Türkiye'ye geri dön
            currentMapType = 'turkey';
            localStorage.setItem('currentMapType', 'turkey');
            if (toggle) toggle.checked = false;
        }
    }
}

// ✅ ESKİ DİCEBEAR LİNKLERİNİ TEMİZLE
function sanitizeLocalStorage() {
    console.log("🧹 Dicebear temizliği yapılıyor...");

    // 1. Claimed Provinces
    let hasChange = false;
    Object.keys(claimedProvinces).forEach(key => {
        if (claimedProvinces[key].avatar && claimedProvinces[key].avatar.includes('dicebear')) {
            claimedProvinces[key].avatar = null; // Dicebear varsa sil
            hasChange = true;
        }
    });
    if (hasChange) {
        localStorage.setItem('claimedProvinces', JSON.stringify(claimedProvinces));
        console.log("✅ Topraklardaki Dicebear'lar temizlendi.");
    }

    // 2. Takımlar (bellekteki)
    Object.keys(takimlar).forEach(key => {
        if (takimlar[key].avatar && takimlar[key].avatar.includes('dicebear')) {
            takimlar[key].avatar = null;
        }
    });

    // 3. Hükümdar Listesi
    let hukumdarListesi = JSON.parse(localStorage.getItem('hukumdarListesi')) || [];
    let hukumdarChanged = false;
    hukumdarListesi.forEach(h => {
        if (h.avatar && h.avatar.includes('dicebear')) {
            h.avatar = null;
            hukumdarChanged = true;
        }
    });
    if (hukumdarChanged) {
        localStorage.setItem('hukumdarListesi', JSON.stringify(hukumdarListesi));
        console.log("✅ Lider tablosundaki Dicebear'lar temizlendi.");
    }
}

function getSafeId(name) {
    return name.replace(/\s+/g, '-').replace(/[İıĞğÜüŞşÖöÇç]/g, c => {
        const map = { 'İ': 'I', 'ı': 'i', 'Ğ': 'G', 'ğ': 'g', 'Ü': 'U', 'ü': 'u', 'Ş': 'S', 'ş': 's', 'Ö': 'O', 'ö': 'o', 'Ç': 'C', 'ç': 'c' };
        return map[c] || c;
    });
}

function getUserColor(username) {
    if (!userColors[username]) {
        userColors[username] = COLOR_PALETTE[colorIndex % COLOR_PALETTE.length];
        colorIndex++;
    }
    return userColors[username];
}

function getRandomColor() {
    return COLOR_PALETTE[Math.floor(Math.random() * COLOR_PALETTE.length)];
}

function initSettingsInputs() {
    const datalist = document.getElementById('tiktokGifts');
    if (datalist) {
        TIKTOK_GIFTS_LIST.forEach(gift => {
            const opt = document.createElement('option');
            opt.value = gift;
            datalist.appendChild(opt);
        });
    }
}

// ─────────────────────────────────────────────────
// WATERMARK GÖRÜNÜRLÜK
// ─────────────────────────────────────────────────

function updateWatermarkVisibility() {
    const watermark = document.getElementById('map-watermark');
    if (!watermark) return;

    const claimedCount = Object.keys(claimedProvinces).length;
    const totalProvinces = Object.keys(getActivePaths()).length;

    // Toprağın %30'u alındığında watermark gizlenmeye başlar
    const threshold = totalProvinces * 0.3;

    if (claimedCount >= threshold) {
        watermark.style.opacity = '0';
    } else {
        watermark.style.opacity = '0.05';
    }
}

// ─────────────────────────────────────────────────
// LİDER ŞERİDİ - HÜKÜMDARLIK LİSTESİ
// ─────────────────────────────────────────────────

function updateLeadersTicker() {
    const hukumdarlar = JSON.parse(localStorage.getItem('hukumdarListesi')) || [];
    const sirali = [...hukumdarlar].sort((a, b) => b.sayi - a.sayi).slice(0, 10);

    const ticker = document.getElementById('ticker-content');
    if (!ticker) return;

    if (sirali.length === 0) {
        ticker.innerHTML = '<div class="ticker-item">Henüz hükümdar yok</div>';
        return;
    }

    let html = '';
    for (let i = 0; i < 2; i++) {
        sirali.forEach((h, idx) => {
            let displayAvatar = h.avatar || 'https://i.pravatar.cc/150';

            // 📸 LİSTELERDE DAİMA 100x100 (DÜŞÜK ÇÖZÜNÜRLÜK) KULLAN
            if (displayAvatar && displayAvatar.includes('720x720')) {
                displayAvatar = displayAvatar.replace('720x720', '100x100');
            }

            // Checking for null
            if (!displayAvatar || displayAvatar === 'null') displayAvatar = 'https://i.pravatar.cc/150';

            html += `
                <div class="ticker-item">
                    <span style="font-size: 20px;">${idx + 1}.</span>
                    <img class="ticker-avatar" src="${displayAvatar}" alt="${h.takim}" onerror="this.onerror=null; this.src=retryAvatar('${h.takim}', this.src);">
                    <span class="ticker-name" style="color: ${h.renk}">${h.takim}</span>
                    <span class="ticker-score">${h.sayi} 🏆</span>
                </div>
            `;
        });
    }

    ticker.innerHTML = html;
}

// ─────────────────────────────────────────────────
// BİLDİRİM SİSTEMİ - YENİ BİLDİRİM ESKİYİ SİLER
// ─────────────────────────────────────────────────

function showNotification(message, type = 'normal') {
    const area = document.getElementById('notifications-area');
    if (!area) return;

    // ÖNCEKİ TÜM BİLDİRİMLERİ SİL
    area.innerHTML = '';

    const notif = document.createElement('div');
    notif.className = `notification ${type}`;
    notif.textContent = message;

    area.appendChild(notif);

    setTimeout(() => {
        notif.remove();
    }, 4000);
}

// ─────────────────────────────────────────────────
// TOOLTIP
// ─────────────────────────────────────────────────

function setupTooltip() {
    const tooltip = document.getElementById('province-tooltip');
    if (!tooltip) return;

    document.addEventListener('mousemove', (e) => {
        const target = e.target;
        if (target.classList.contains('province')) {
            const provinceName = target.getAttribute('data-name');
            tooltip.textContent = provinceName;
            tooltip.style.display = 'block';
            tooltip.style.left = (e.pageX + 15) + 'px';
            tooltip.style.top = (e.pageY + 15) + 'px';
        } else {
            tooltip.style.display = 'none';
        }
    });
}

// ─────────────────────────────────────────────────
// PROVINCE RENDERING
// ─────────────────────────────────────────────────

function renderProvinces() {
    const group = document.getElementById('provinces-group');

    Object.entries(getActivePaths()).forEach(([name, path]) => {
        const safeId = getSafeId(name);

        const provincePath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        provincePath.setAttribute('d', path);
        provincePath.setAttribute('class', 'province');
        provincePath.setAttribute('data-name', name);
        provincePath.setAttribute('id', `province-${safeId}`);

        provincePath.addEventListener('click', (e) => handleProvinceClick(name, e));
        provincePath.addEventListener('mouseenter', (e) => {
            if (isShiftDown && currentUser) {
                assignProvinceToUser(name);
            }
        });

        group.appendChild(provincePath);
    });
}

// ─────────────────────────────────────────────────
// KEYBOARD LISTENERS
// ─────────────────────────────────────────────────

function setupKeyboardListeners() {
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Shift') {
            isShiftDown = true;
        }
        if (e.key === 'Enter' && document.activeElement.id === 'username-input') {
            fetchUser();
        }
        if (e.key === 'Enter' && document.activeElement.id === 'tiktok-live-input') {
            connectTikTok();
        }
    });

    document.addEventListener('keyup', (e) => {
        if (e.key === 'Shift') {
            isShiftDown = false;
        }
    });
}

// ─────────────────────────────────────────────────
// PROVINCE CLICK HANDLING
// ─────────────────────────────────────────────────

function handleProvinceClick(name, event) {
    if (event.shiftKey && event.ctrlKey) {
        resetAllProvinces();
        return;
    }

    if (event.ctrlKey) {
        clearProvince(name);
        return;
    }

    if (event.altKey) {
        if (currentUser) {
            giveAllProvinces();
        } else {
            showToast('Önce bir kullanıcı seçin!');
        }
        return;
    }

    if (currentUser) {
        assignProvinceToUser(name);
    } else {
        showToast('Önce bir kullanıcı seçin!');
    }
}

function giveAllProvinces() {
    if (!currentUser) return;

    const allProvinces = Object.keys(getActivePaths());
    let count = 0;

    allProvinces.forEach(name => {
        if (!claimedProvinces[name] || claimedProvinces[name].username !== currentUser.username) {
            assignProvinceToUser(name, true);
            count++;
        }
    });

    showNotification(`🎉 ${currentUser.displayName} tüm haritayı fethetti! (${count} il)`, 'normal');
}

function resetAllProvinces() {
    const allProvinces = Object.keys(claimedProvinces);

    if (allProvinces.length === 0) {
        showToast('Harita zaten boş!');
        return;
    }

    allProvinces.forEach(name => {
        const safeId = getSafeId(name);
        clearProvinceVisuals(name, safeId);
    });

    claimedProvinces = {};
    userColors = {};
    colorIndex = 0;
    takimlar = {};
    haritaHakimi = null;

    // localStorage'u temizle ve BOŞ OBJE KAYDET
    localStorage.setItem('claimedProvinces', JSON.stringify({}));

    document.querySelectorAll('.user-border-group').forEach(el => el.remove());
    document.querySelectorAll('.username-label').forEach(el => el.remove());

    updateLeadersTicker();
    updateWatermarkVisibility();
    updateMapBordersState(); // ✅ YENİ: Sınırları tekrar boya
    showNotification('🗑️ Tüm harita sıfırlandı!', 'normal');
}

// ─────────────────────────────────────────────────
// ASSIGN PROVINCE
// ─────────────────────────────────────────────────

function assignProvinceToUser(name, silent = false, forcedUser = null) {
    const targetUser = forcedUser || currentUser;

    if (!targetUser) return false;

    const safeId = getSafeId(name);
    const provinceEl = document.getElementById(`province-${safeId}`);
    if (!provinceEl) return false;

    if (claimedProvinces[name] && claimedProvinces[name].username === targetUser.username) {
        return true;
    }

    if (claimedProvinces[name]) {
        clearProvinceVisuals(name, safeId);
    }

    claimOrder++;

    const userColor = getUserColor(targetUser.username);

    claimedProvinces[name] = {
        username: targetUser.username,
        displayName: targetUser.displayName,
        avatar: targetUser.avatar,
        color: userColor,
        order: claimOrder,
        timestamp: Date.now()
    };

    // localStorage'a kaydet
    localStorage.setItem('claimedProvinces', JSON.stringify(claimedProvinces));

    provinceEl.classList.add('claimed');
    provinceEl.style.stroke = userColor;

    provinceEl.style.stroke = userColor;

    // FOTOĞRAFLI MOD KONTROLÜ
    if (PHOTO_MODE) {
        // Resim görünür olacaksa path fill transparent olmalı
        provinceEl.style.fill = 'transparent';
        revealProvinceWithUserImage(name, safeId, targetUser.avatar, targetUser.displayName);
    } else {
        // Sadece renk modu
        provinceEl.style.fill = userColor;
        // Eski resim kalıntılarını temizle ama "claimed" class'ı kalsın
        const wrapper = document.getElementById(`wrapper-${safeId}`);
        if (wrapper) wrapper.remove();
        const clipPath = document.getElementById(`clip-${safeId}`);
        if (clipPath) clipPath.remove();
    }

    updateAllBorders();
    updateLeadersTicker();
    updateWatermarkVisibility();

    if (!isShiftDown && !silent) {
        showNotification(`🎉 ${targetUser.displayName} → ${name}`, 'normal');
    }

    return true;
}

function clearProvince(name) {
    const safeId = getSafeId(name);

    if (!claimedProvinces[name]) {
        showToast(`${name} zaten boş!`);
        return;
    }

    clearProvinceVisuals(name, safeId);
    delete claimedProvinces[name];

    // localStorage'a kaydet
    localStorage.setItem('claimedProvinces', JSON.stringify(claimedProvinces));

    updateAllBorders();
    updateLeadersTicker();
    updateWatermarkVisibility();
    showToast(`🗑️ ${name} temizlendi`);
}

function clearProvinceVisuals(name, safeId) {
    const provinceEl = document.getElementById(`province-${safeId}`);
    if (provinceEl) {
        provinceEl.classList.remove('claimed');
        // ✅ DÜZELTİLDİ: Stroke'u siyaha boyama, null yap ki updateMapBordersState yönetebilsin
        provinceEl.style.stroke = '';
        provinceEl.style.strokeWidth = '';
        provinceEl.style.fill = ''; // Fill'i de temizle
    }

    const wrapper = document.getElementById(`wrapper-${safeId}`);
    if (wrapper) wrapper.remove();

    const clipPath = document.getElementById(`clip-${safeId}`);
    if (clipPath) clipPath.remove();
}

// ─────────────────────────────────────────────────
// OYUN MOTORU
// ─────────────────────────────────────────────────

/* ✅ AVATAR GÜNCELLEME YARDIMCISI (Toplu Görsel Yenileme) */
function updateUserProvinces(username, newAvatar) {
    let updatedCount = 0;
    Object.keys(claimedProvinces).forEach(ilAdi => {
        if (claimedProvinces[ilAdi].username === username) {
            // Veriyi güncelle
            claimedProvinces[ilAdi].avatar = newAvatar;
            // Görseli güncelle
            const safeId = getSafeId(ilAdi);
            revealProvinceWithUserImage(ilAdi, safeId, newAvatar, claimedProvinces[ilAdi].displayName);
            updatedCount++;
        }
    });
    if (updatedCount > 0) {
        console.log(`🔄 ${username} için ${updatedCount} ilin görseli güncellendi.`);
        localStorage.setItem('claimedProvinces', JSON.stringify(claimedProvinces));
    }
}

async function oyunMotoru(uniqueId, nickname, mapPower, shieldDamage, avatarUrl) {
    // 🚫 BLOCKED USER CHECK
    if (blockedUsers.has(uniqueId)) {
        console.log(`🚫 Engelli kullanıcı girişimi: ${nickname}`);
        return;
    }

    const tumIller = Object.keys(getActivePaths());
    if (tumIller.length === 0) return;

    const sadeceInit = (mapPower === 0 && shieldDamage === 0);

    let avatar;

    // ✅ CACHE KONTROL
    if (avatarCache[uniqueId]) {
        console.log('✅ Cache hit (oyunMotoru):', uniqueId);
        const cached = avatarCache[uniqueId];
        avatar = typeof cached === 'object' ? cached.highRes : cached;
    } else {
        console.log('🔍 API çağrısı (oyunMotoru):', uniqueId);

        // 📸 FOTOĞRAFLI MOD KAPALIYSA API ÇAĞRISINI ATLA
        if (!PHOTO_MODE) {
            console.log('📸 Photo Mode OFF - API Atlanıyor, eldeki avatar kullanılıyor');

            const cached = avatarCache[uniqueId];
            if (cached) {
                avatar = cached.highRes;
            } else if (avatarUrl && avatarUrl !== 'null' && avatarUrl !== 'undefined') {
                avatar = avatarUrl;
            } else if (takimlar[uniqueId] && takimlar[uniqueId].avatar) {
                avatar = takimlar[uniqueId].avatar;
            } else {
                avatar = null;
            }

            // Cache'e kaydet
            if (avatar) avatarCache[uniqueId] = { highRes: avatar, lowRes: avatar };
        } else {
            try {
                // 🛠️ Bot'tan yeni veri yapısını iste (v6+)
                const response = await fetch(`${API_URL}/api/tiktok/user/${uniqueId}`, {
                    signal: AbortSignal.timeout(5000)
                });

                if (response.ok) {
                    const userData = await response.json();

                    // Bot highRes/lowRes döndürüyor olabilir veya eski avatar döndürüyor olabilir
                    let hq = userData.highRes || userData.avatar || userData.profilePicture;
                    let lq = userData.lowRes || avatarUrl || hq;

                    if (hq && hq.includes('100x100')) hq = hq.replace('100x100', '720x720');

                    avatar = hq;
                    avatarCache[uniqueId] = { highRes: hq, lowRes: lq };

                } else {
                    throw new Error('API error');
                }
            } catch (error) {
                console.log('⚠️ API hatası, socket görseli kullanılıyor:', error.message);
                avatar = (avatarUrl && avatarUrl !== 'null' && avatarUrl !== 'undefined') ? avatarUrl : null;
                avatarCache[uniqueId] = { highRes: avatar, lowRes: avatar };
            }
        }
        console.log('💾 Cache\'e kaydedildi:', uniqueId);
    }

    // Takım kontrolü (devamı aynı...)
    if (!takimlar[uniqueId]) {
        const renk = getUserColor(uniqueId);
        takimlar[uniqueId] = {
            id: uniqueId,
            name: nickname,
            renk: renk,
            sehirSayisi: 0,
            kalkan: 0,
            avatar: (typeof avatar === 'object' ? avatar.highRes : avatar)
        };
        console.log(`🆕 Yeni takım: ${nickname}`);
    } else {
        const oldAvatar = takimlar[uniqueId].avatar;
        takimlar[uniqueId].name = nickname;
        takimlar[uniqueId].avatar = (typeof avatar === 'object' ? avatar.highRes : avatar);

        if (oldAvatar !== avatar) {
            updateUserProvinces(uniqueId, avatar);
        }
    }

    if (sadeceInit) return;
    if (mapPower < 1) mapPower = 1;

    console.log(`🎮 ${nickname} - ${mapPower} GÜÇ ile saldırıyor`);

    const oyuncu = takimlar[uniqueId];

    // HAKİM KONTROLÜ
    if (haritaHakimi) {
        const kral = takimlar[haritaHakimi];

        if (haritaHakimi === uniqueId) {
            kral.kalkan += shieldDamage;
            showNotification(`🛡️ ${nickname} +${shieldDamage} kalkan kazandı!`, 'normal');
            updateCountdownCard(kral.id);
            return;
        } else {
            if (kral.kalkan > 0) {
                const hasar = Math.min(kral.kalkan, shieldDamage);

                console.log(`🛡️ HESAPLAMA: Kalkan=${kral.kalkan}, Vuruş=${shieldDamage}, Hasar=${hasar}, Mevcut Güç=${mapPower}`);

                kral.kalkan -= hasar;
                mapPower -= hasar;

                console.log(`🛡️ SONUÇ: Yeni Kalkan=${kral.kalkan}, Kalan Güç=${mapPower}`);

                updateCountdownCard(kral.id);

                if (kral.kalkan > 0 || mapPower <= 0) {
                    showNotification(`🛡️ ${kral.name} korundu! Kalan kalkan: ${kral.kalkan}`, 'normal');
                    return;
                }
            }

            durdurGeriSayim();
            haritaHakimi = null;
        }
    }

    // İLK TOPRAK
    if (oyuncu.sehirSayisi === 0 && mapPower > 0) {
        let hedefIl = null;

        const ozelHedefIsim = SPECIAL_STARTS[uniqueId.toLowerCase()];
        if (ozelHedefIsim && !claimedProvinces[ozelHedefIsim]) {
            hedefIl = ozelHedefIsim;
            console.log(`🎯 ${nickname} özel başlangıç: ${hedefIl}`);
        }

        if (!hedefIl) {
            const bosIller = tumIller.filter(il => !claimedProvinces[il]);
            if (bosIller.length > 0) {
                hedefIl = bosIller[Math.floor(Math.random() * bosIller.length)];
            } else {
                hedefIl = tumIller[Math.floor(Math.random() * tumIller.length)];
            }
            console.log(`🎲 ${nickname} rastgele başlangıç: ${hedefIl}`);
        }

        if (hedefIl) {
            // ✅ DÜZELTİLDİ: Global currentUser yerine yerel nesne kullanımı
            const userObject = {
                username: uniqueId,
                displayName: nickname,
                avatar: avatar
            };

            // Globali de güncelle (Manuel müdahaleler için gerekebilir)
            currentUser = userObject;

            const assigned = assignProvinceToUser(hedefIl, true, userObject);

            if (assigned) {
                oyuncu.sehirSayisi++;
                mapPower--;
                console.log(`✅ ${nickname} ilk toprağı aldı: ${hedefIl}. Kalan güç: ${mapPower}`);
            } else {
                console.log(`❌ ${nickname} ilk toprağı ALAMADI: ${hedefIl}.`);
            }
        }
    }

    // KALAN GÜCÜ YAYIL
    if (mapPower > 0) {
        console.log(`🔥 ${nickname} ${mapPower} güç ile yayılıyor...`);
        cokluYayil(oyuncu, mapPower);
    } else {
        console.log(`⚠️ ${nickname} - Güç kalmadı!`);
    }
}

// ─────────────────────────────────────────────────
// ÇOKLU YAYIL - HER KULLANICI İÇİN TEK INTERVAL
// ─────────────────────────────────────────────────

// ─────────────────────────────────────────────────
// ÇOKLU YAYIL - STACKING SİSTEMİ (KESİNTİSİZ)
// ─────────────────────────────────────────────────

function cokluYayil(takim, adet) {
    if (!adet || isNaN(adet) || adet <= 0) return;

    // Eğer zaten bir yayılma işlemi varsa, kuyruğa ekle (Stacking)
    if (activeIntervals[takim.id]) {
        takim.pendingExpansion = (takim.pendingExpansion || 0) + adet;
        console.log(`➕ ${takim.name} yayılmasına +${adet} eklendi. (Toplam kalan: ${takim.pendingExpansion})`);
        return;
    }

    // Yeni başlat
    // ✅ FIX: Overwrite riskini önle (Eğer eski pending varsa üzerine ekle)
    takim.pendingExpansion = (takim.pendingExpansion || 0) + adet;
    const toplamIl = Object.keys(getActivePaths()).length;

    console.log(`🔥 ${takim.name} için yayılma başladı: ${adet} toprak`);

    const interval = setInterval(() => {
        // ✅ KALKAN kontrolü oyunMotoru'da yapıldı, burada tekrar kontrol KALDIRILDI
        // Eğer buraya geldiyse, kullanıcı kalkan hasarını zaten vermiştir

        // 2. Kalan Hakkımız Bitti mi?
        if (takim.pendingExpansion <= 0) {
            clearInterval(interval);
            delete activeIntervals[takim.id];
            return;
        }

        // 3. Harita Doldu mu? (Win Condition)
        const mevcutIlSayisi = Object.entries(claimedProvinces)
            .filter(([_, data]) => data.username === takim.id)
            .length;

        if (mevcutIlSayisi >= toplamIl) {
            const kalanGuc = takim.pendingExpansion;
            if (kalanGuc > 0) {
                takim.kalkan += kalanGuc;
                showNotification(`🛡️ ${takim.name} tüm haritayı fethetti! +${kalanGuc} kalkan!`, 'normal');
            }
            takim.pendingExpansion = 0;
            clearInterval(interval);
            delete activeIntervals[takim.id];
            if (yarismaAktif) {
                console.log(`⏳ Yarışma aktif, ${takim.name} hakimiyeti kuyruğa alındı.`);
                hakimiyetKuyrukta = takim;
            } else {
                baslatGeriSayim(takim);
            }
            return;
        }

        // 4. Genişle ve Azalt
        genisle(takim);
        takim.pendingExpansion--;

    }, 50);

    // KAYDET
    activeIntervals[takim.id] = interval;
}
// ─────────────────────────────────────────────────
// GENİŞLE
// ─────────────────────────────────────────────────

function genisle(takim) {
    const sahipOlduklarimiz = Object.entries(claimedProvinces)
        .filter(([_, data]) => data.username === takim.id)
        .map(([ilAdi, _]) => ilAdi);

    if (sahipOlduklarimiz.length === 0) {
        // ✅ SELF-HEALING: Eğer toprağı yoksa ama sistem var sanıyorsa düzelt
        // Sadece düzeltmek yetmez, bu tur boşa gitmesin diye HEMEN bir toprak verelim
        console.log(`⚠️ DÜZELTME: ${takim.name} toprağı yok. Yeniden doğuyor...`);
        takim.sehirSayisi = 0;

        // Hemen bir toprak ver ki bu gift boşa gitmesin
        const tumIller = Object.keys(getActivePaths());
        const bosIller = tumIller.filter(il => !claimedProvinces[il]);
        const hedefIl = bosIller.length > 0
            ? bosIller[Math.floor(Math.random() * bosIller.length)]
            : tumIller[Math.floor(Math.random() * tumIller.length)];

        if (hedefIl) {
            const userObject = {
                username: takim.id,
                displayName: takim.name,
                avatar: takim.avatar
            };
            // Global support
            currentUser = userObject;

            const assigned = assignProvinceToUser(hedefIl, true, userObject);
            if (assigned) {
                takim.sehirSayisi = 1;
                console.log(`✅ ${takim.name} kurtarıldı ve ${hedefIl} verildi.`);
            }
        }
        return;
    }

    const kaynak = sahipOlduklarimiz[Math.floor(Math.random() * sahipOlduklarimiz.length)];
    const kaynakSafeId = getSafeId(kaynak);
    const kaynakPath = document.getElementById(`province-${kaynakSafeId}`);
    if (!kaynakPath) return;

    const kaynakBBox = kaynakPath.getBBox();
    const kaynakCenter = {
        x: kaynakBBox.x + kaynakBBox.width / 2,
        y: kaynakBBox.y + kaynakBBox.height / 2
    };

    let hedef = null;
    let minMesafe = Infinity;

    // ✅ DÜZELTİLDİ: Tüm illeri kontrol et
    Object.keys(getActivePaths()).forEach(ilAdi => {
        // Kendi toprağı mı?
        if (claimedProvinces[ilAdi] && claimedProvinces[ilAdi].username === takim.id) {
            return; // Zaten bizim, atla
        }

        const safeId = getSafeId(ilAdi);
        const path = document.getElementById(`province-${safeId}`);
        if (!path) return;

        const bbox = path.getBBox();
        const center = {
            x: bbox.x + bbox.width / 2,
            y: bbox.y + bbox.height / 2
        };

        const dx = kaynakCenter.x - center.x;
        const dy = kaynakCenter.y - center.y;
        const mesafe = dx * dx + dy * dy;

        if (mesafe < minMesafe) {
            minMesafe = mesafe;
            hedef = ilAdi;
        }
    });

    if (hedef) {
        sehriEleGecir(takim, hedef);
    } else {
        console.log(`⚠️ UYARI: ${takim.name} için uygun genişleme hedefi bulunamadı!`);
    }
}
// ─────────────────────────────────────────────────
// ŞEHRİ ELE GEÇİR
// ─────────────────────────────────────────────────

function sehriEleGecir(alanTakim, ilAdi) {
    const eskiSahip = claimedProvinces[ilAdi];

    // ✅ ZATEN BİZİMSE ATLA
    if (eskiSahip && eskiSahip.username === alanTakim.id) {
        console.log(`⏭️ ${ilAdi} zaten ${alanTakim.name}'e ait, atlanıyor`);
        return;
    }

    if (eskiSahip && eskiSahip.username !== alanTakim.id) {
        const eskiTakim = takimlar[eskiSahip.username];

        if (eskiTakim && eskiTakim.kalkan > 0) {
            eskiTakim.kalkan--;
            console.log(`🛡️ ${eskiTakim.name} kalkanla korundu! Kalan: ${eskiTakim.kalkan}`);

            if (eskiTakim.id === haritaHakimi) {
                updateCountdownCard(eskiTakim.id);
            }
            return;
        }

        if (eskiTakim) {
            eskiTakim.sehirSayisi--;
            console.log(`📉 ${eskiTakim.name} ${ilAdi} kaybetti. Kalan: ${eskiTakim.sehirSayisi}`);

            if (eskiTakim.sehirSayisi <= 0) {
                console.log(`💀 ${eskiTakim.name} ELENDİ!`);
                takimElendi(eskiTakim, alanTakim);
            }
        }
    }

    const userObject = {
        username: alanTakim.id,
        displayName: alanTakim.name,
        avatar: alanTakim.avatar
    };

    // Global support
    currentUser = userObject;

    assignProvinceToUser(ilAdi, true, userObject);

    // ✅ DÜZELTİLDİ: Gerçek sayıyı güncelle
    const mevcutIlSayisi = Object.entries(claimedProvinces)
        .filter(([_, data]) => data.username === alanTakim.id)
        .length;

    alanTakim.sehirSayisi = mevcutIlSayisi;

    console.log(`✅ ${alanTakim.name} ${ilAdi} aldı. Toplam: ${alanTakim.sehirSayisi}`);
}

// ─────────────────────────────────────────────────
// TAKIM ELENDİ
// ─────────────────────────────────────────────────

// ─────────────────────────────────────────────────
// ELENDİ EKRANI SHOW
// ─────────────────────────────────────────────────
function showEliminationScreen(eliminated, eliminator) {
    if (typeof yarismaAktif !== 'undefined' && yarismaAktif) return;

    const overlay = document.getElementById('elimination-overlay');
    const eliminatorName = document.getElementById('eliminator-name');
    const eliminatorAvatar = document.getElementById('eliminator-avatar');
    const eliminatedName = document.getElementById('eliminated-name');
    const eliminatedAvatar = document.getElementById('eliminated-avatar');

    if (!overlay || !eliminatorName || !eliminatedName) return;

    // İçerik Doldur
    eliminatorName.textContent = eliminator ? eliminator.name : 'SİSTEM';
    eliminatorAvatar.src = eliminator ? eliminator.avatar : 'https://p16-tiktokcdn-com.z1.picture.vip.sc1080.com/tos-maliva-avt-0068/193233827d04d30cb06eb56b26d83a18~c5_100x100.jpeg'; // Default avatar

    eliminatedName.textContent = eliminated.name;
    eliminatedAvatar.src = eliminated.avatar;

    // CSS Sınıflarını Ayarla (Varsa temizle)
    overlay.classList.remove('active');
    void overlay.offsetWidth; // Reflow reset

    // Göster
    overlay.classList.add('active');

    // Ses Efekti (Opsiyonel)
    // playSound('elimination'); 

    // 4 Saniye Sonra Gizle
    setTimeout(() => {
        overlay.classList.remove('active');
    }, 4000);
}

// ─────────────────────────────────────────────────
// TAKIM ELENDİ
// ─────────────────────────────────────────────────

function takimElendi(takim, eliminator = null) {
    // Elendi ekranını göster
    showEliminationScreen(takim, eliminator);
    Object.entries(claimedProvinces).forEach(([ilAdi, data]) => {
        if (data.username === takim.id) {
            delete claimedProvinces[ilAdi];

            const safeId = getSafeId(ilAdi);
            clearProvinceVisuals(ilAdi, safeId);
        }
    });

    // ✅ FIX: Eğer bu takımın aktif bir yayılma intervali varsa temizle!
    if (activeIntervals[takim.id]) {
        clearInterval(activeIntervals[takim.id]);
        delete activeIntervals[takim.id];
        console.log(`🧹 ${takim.name} elendi, aktif yayılma durduruldu.`);
    }

    delete takimlar[takim.id];

    updateAllBorders();
    updateLeadersTicker();
    updateWatermarkVisibility();

    // showNotification(`💀 ${takim.name} ELENDİ!`, 'eliminated'); // Artık yeni ekran kullanılıyor
}


// ─────────────────────────────────────────────────
// KALKAN EKLE
// ─────────────────────────────────────────────────

async function kalkanEkle(uniqueId, nickname, avatarUrl, miktar) {
    if (!takimlar[uniqueId]) {
        await oyunMotoru(uniqueId, nickname, 0, 0, avatarUrl);
    }

    if (takimlar[uniqueId]) {
        takimlar[uniqueId].kalkan += miktar;

        console.log(`🛡️ ${nickname} +${miktar} kalkan. Toplam kalkan: ${takimlar[uniqueId].kalkan}`);

        if (haritaHakimi === uniqueId) {
            updateCountdownCard(uniqueId);
        }

        showNotification(`🛡️ ${nickname} +${miktar} kalkan kazandı!`, 'normal');
    }
}

// ─────────────────────────────────────────────────
// SKOR EKLE
// ─────────────────────────────────────────────────

async function skorEkle(uniqueId, nickname, avatarUrl, hediyeAdi, puan) {
    console.log(`🏆 ${nickname} +${puan} puan (${hediyeAdi})`);

    // ✅ DÜZELTİLDİ: Güncel listeyi yükle
    hukumdarlar = JSON.parse(localStorage.getItem('hukumdarListesi')) || [];

    // ✅ MANUEL İLE AYNI MANTIK - API'DEN ÇEK
    let avatar = `https://api.dicebear.com/7.x/avataaars/svg?seed=${uniqueId}&backgroundColor=b6e3f4,c0aede,d1d4f9&size=512`;

    // 📸 FOTOĞRAFLI MOD KAPALIYSE VE GELEN AVATAR VARSA ONU KULLAN
    if (!PHOTO_MODE && avatarUrl && avatarUrl !== 'null') {
        avatar = avatarUrl;
    }
    // FOTOĞRAFLI MOD AÇIKSA TAZESİNİ ÇEKMEYE ÇALIŞ
    else {
        try {
            const response = await fetch(`${API_URL}/api/tiktok/user/${uniqueId}`);

            if (response.ok) {
                const userData = await response.json();

                let rawAvatar = userData.avatar || userData.profilePicture;

                // 📸 MOD AÇIKSA 720x720 YAP
                if (PHOTO_MODE && rawAvatar && rawAvatar.includes('100x100')) {
                    rawAvatar = rawAvatar.replace('100x100', '720x720');
                }

                if (rawAvatar) {
                    avatar = rawAvatar;
                }
            }
        } catch (e) {
            // Hata olursa ve eldeki avatarUrl varsa onu kullan
            if (avatarUrl) avatar = avatarUrl;
            console.log('Avatar API hatası, varsayılan/eldeki kullanılıyor:', e);
        }
    }

    let mevcut = hukumdarlar.find(x => x.id === uniqueId);

    if (mevcut) {
        mevcut.sayi += puan;
        mevcut.takim = nickname;
        mevcut.avatar = avatar;  // ✅ RAW URL
    } else {
        const renk = getRandomColor();
        hukumdarlar.push({
            id: uniqueId,
            takim: nickname,
            renk: renk,
            sayi: puan,
            avatar: avatar  // ✅ RAW URL
        });
    }

    localStorage.setItem('hukumdarListesi', JSON.stringify(hukumdarlar));

    showNotification(`🏆 ${nickname} +${puan} puan (${hediyeAdi})`, 'gift');
}

// ─────────────────────────────────────────────────
// LİKE SİSTEMİ
// ─────────────────────────────────────────────────

async function handleLike(data) {
    const likeCount = data.likeCount || data.likes || data.count || data.totalLikeCount || 1;

    globalLikeCount += likeCount;
    const HEDEF = LIKE_CONFIG.targetLikes;

    if (globalLikeCount >= HEDEF) {
        const tetiklenmeSayisi = Math.floor(globalLikeCount / HEDEF);
        globalLikeCount = globalLikeCount % HEDEF;
        const toplamGuc = tetiklenmeSayisi * LIKE_CONFIG.power;

        const nickname = data.nickname || data.user?.nickname || data.uniqueId || 'Anonim';
        const uniqueId = data.uniqueId || data.user?.uniqueId || data.userId || nickname;

        // Avatar al
        let avatar = data.user?.profilResmi || '';
        if (!avatar) {
            avatar = null;
        }

        showNotification(`👍 ${HEDEF} BEĞENİ! ${nickname} SALDIRIYOR!`, 'normal');

        await oyunMotoru(uniqueId, nickname, toplamGuc, toplamGuc, avatar);
    }
}
// ─────────────────────────────────────────────────
// GERİ SAYIM
// ─────────────────────────────────────────────────

function baslatGeriSayim(kral) {
    if (yarismaAktif) {
        console.log(`⏳ Yarışma aktif, ${kral.name} hakimiyeti kuyruğa alındı.`);
        hakimiyetKuyrukta.push(kral);
        return;
    }

    haritaHakimi = kral.id;
    kalanSure = GAME_CONFIG.countdownDuration;
    isPaused = false;

    // 🛰️ SUNUCUYA BİLDİR
    if (socket && socket.connected) {
        socket.emit('hakimiyet-basladi');
    }

    const overlay = document.getElementById('countdown-overlay');
    const timer = document.getElementById('cd-timer');

    if (overlay) {
        updateCountdownCard(kral.id);
        if (timer) {
            timer.innerText = kalanSure;
            timer.classList.remove('warning');
            timer.classList.add('safe');
        }
        // CSS ile display: flex kontrol ediliyor, sadece active class ekle
        overlay.classList.add('active');
    }

    if (geriSayimTimer) clearInterval(geriSayimTimer);

    geriSayimTimer = setInterval(() => {
        if (!isPaused) {
            kalanSure--;
            if (timer) {
                timer.innerText = kalanSure;
                // 10 saniye altında warning modu
                if (kalanSure <= 10) {
                    timer.classList.remove('safe');
                    timer.classList.add('warning');
                } else {
                    timer.classList.remove('warning');
                    timer.classList.add('safe');
                }
            }

            if (kalanSure <= 0) {
                clearInterval(geriSayimTimer);
                if (overlay) {
                    overlay.classList.remove('active');
                }

                // 🛰️ SUNUCUYA BİLDİR
                if (socket && socket.connected) {
                    socket.emit('hakimiyet-bitti');
                }

                oyunuBitir(kral);
            }
        }
    }, 1000);
}

// ✅ MANUEL GERİ SAYIM BAŞLATMA
async function manuelGeriSayimBaslat() {
    const usernameInput = document.getElementById('manuelCountdownUsername');
    const shieldInput = document.getElementById('manuelCountdownShield');

    if (!usernameInput) return;

    let username = usernameInput.value.trim().replace('@', '');
    if (!username) {
        showToast('⚠️ Lütfen kullanıcı adı girin!');
        return;
    }

    const kalkanDegeri = parseInt(shieldInput?.value) || 0;

    // Ayarlar modalını kapat
    const modal = document.getElementById('giftModal');
    if (modal) modal.style.display = 'none';

    showToast(`⏳ ${username} için geri sayım hazırlanıyor...`);

    // Avatar çek
    // Avatar çek
    let avatar = null;
    let displayName = username;

    try {
        const response = await fetch(`${API_URL}/api/tiktok/user/${username}`, {
            signal: AbortSignal.timeout(5000)
        });

        if (response.ok) {
            const userData = await response.json();
            if (userData.avatar) {
                let rawAvatar = userData.avatar;
                if (rawAvatar.includes('100x100')) {
                    rawAvatar = rawAvatar.replace('100x100', '720x720');
                }
                avatar = rawAvatar;
            }
            if (userData.displayName) {
                displayName = userData.displayName;
            }
        }
    } catch (error) {
        console.log('⚠️ Avatar çekilemedi, varsayılan kullanılıyor');
    }

    // Cache'e kaydet
    avatarCache[username] = { highRes: avatar, lowRes: avatar };

    // Renk al
    const renk = getUserColor(username);

    // Takım oluştur veya güncelle
    if (!takimlar[username]) {
        takimlar[username] = {
            id: username,
            name: displayName,
            renk: renk,
            sehirSayisi: 0,
            kalkan: kalkanDegeri,
            avatar: avatar
        };
    } else {
        takimlar[username].kalkan = kalkanDegeri;
        takimlar[username].avatar = avatar;
        takimlar[username].name = displayName;
    }

    // Eğer kullanıcının hiç toprağı yoksa rastgele bir toprak ver
    if (takimlar[username].sehirSayisi === 0) {
        const tumIller = Object.keys(getActivePaths());
        const bosIller = tumIller.filter(il => !claimedProvinces[il]);
        const hedefIl = bosIller.length > 0
            ? bosIller[Math.floor(Math.random() * bosIller.length)]
            : tumIller[Math.floor(Math.random() * tumIller.length)];

        // Toprağı ver
        const safeId = getSafeId(hedefIl);
        const provinceEl = document.getElementById(`province-${safeId}`);

        claimOrder++;
        claimedProvinces[hedefIl] = {
            username: username,
            displayName: displayName,
            avatar: avatar,
            color: renk,
            order: claimOrder,
            timestamp: Date.now()
        };

        if (provinceEl) {
            provinceEl.classList.add('claimed');
            provinceEl.style.stroke = renk;
        }

        revealProvinceWithUserImage(hedefIl, safeId, avatar, displayName);
        takimlar[username].sehirSayisi = 1;

        updateAllBorders();
        updateWatermarkVisibility();
    }

    // Geri sayımı başlat
    console.log(`🚀 Manuel geri sayım: ${displayName} - Kalkan: ${kalkanDegeri}`);
    baslatGeriSayim(takimlar[username]);

    showNotification(`⏱️ ${displayName} için geri sayım başladı! Kalkan: ${kalkanDegeri}`, 'normal');

    // Input'ları temizle
    usernameInput.value = '';
    if (shieldInput) shieldInput.value = '0';
}

function updateCountdownCard(kralId) {
    const g = takimlar[kralId];
    if (g) {
        const avatar = document.getElementById('cd-avatar');
        const name = document.getElementById('cd-name');
        const shield = document.getElementById('cd-shield');

        if (avatar) avatar.src = g.avatar;
        if (name) name.innerText = g.name;
        // Yeni yapıda sadece sayı, emoji ayrı elementte
        if (shield) shield.innerText = g.kalkan;
    }
}

function togglePause() {
    isPaused = !isPaused;
    const btn = document.getElementById('cd-btn');
    if (btn) {
        btn.innerText = isPaused ? "DEVAM ET" : "DURDUR";
    }
}

function durdurGeriSayim() {
    if (geriSayimTimer) clearInterval(geriSayimTimer);
    const overlay = document.getElementById('countdown-overlay');
    if (overlay) overlay.classList.remove('active');
    haritaHakimi = null;

    // 🛰️ SUNUCUYA BİLDİR
    if (socket && socket.connected) {
        socket.emit('hakimiyet-bitti');
    }
}

function closeCountdownCard() {
    durdurGeriSayim();
}

// ─────────────────────────────────────────────────
// OYUN BİTİŞ
// ─────────────────────────────────────────────────

function oyunuBitir(kazanan) {
    // ✅ DÜZELTİLDİ: Her zaman localStorage'dan güncel listeyi al
    hukumdarlar = JSON.parse(localStorage.getItem('hukumdarListesi')) || [];

    let m = hukumdarlar.find(x => x.id === kazanan.id);

    if (m) {
        m.sayi++;
        m.avatar = kazanan.avatar;
    } else {
        hukumdarlar.push({
            id: kazanan.id,
            takim: kazanan.name,
            renk: kazanan.renk,
            sayi: 1,
            avatar: kazanan.avatar
        });
    }

    localStorage.setItem('hukumdarListesi', JSON.stringify(hukumdarlar));

    // 🏆 YENİ WINNER MODAL ÇAĞRISI
    if (window.showWinnerModal) {
        window.showWinnerModal(kazanan.name, kazanan.avatar, 1);
    }

    // 5 Saniye Sonra Haritayı Sıfırla
    setTimeout(() => {
        if (window.hideWinnerModal) window.hideWinnerModal();
        resetAllProvinces();
    }, 5000);
}


// ─────────────────────────────────────────────────
// HEDİYE AYARLARI
// ─────────────────────────────────────────────────

function getSettingsValue(list, giftName, giftDiamondCount = null) {
    // İsim eşleşmesi bul
    let matchKey = null;
    let matchVal = null;

    if (list[giftName]) {
        matchKey = giftName;
        matchVal = list[giftName];
    } else {
        let lowerInput = giftName.toLowerCase().trim();
        if (GIFT_TRANSLATOR[lowerInput]) {
            let translatedName = GIFT_TRANSLATOR[lowerInput];
            if (list[translatedName]) {
                matchKey = translatedName;
                matchVal = list[translatedName];
            }
        }

        if (!matchVal) {
            for (let key in list) {
                if (key.toLowerCase().trim() === lowerInput) {
                    matchKey = key;
                    matchVal = list[key];
                    break;
                }
            }
        }
    }

    if (!matchVal) return null;

    // 💎 DIAMOND COUNT KONTROLÜ
    // Eğer ayarlarda diamondCount tanımlıysa VE gelen hediyenin diamondCount'u biliniyorsa,
    // eşleşmiyorsa null dön (aynı isimli farklı hediye)
    if (typeof matchVal === 'object' && matchVal.diamondCount && matchVal.diamondCount > 0 && giftDiamondCount !== null && giftDiamondCount > 0) {
        if (matchVal.diamondCount !== giftDiamondCount) {
            console.log(`⚠️ Diamond count uyuşmazlığı: ${giftName} ayar=${matchVal.diamondCount} gelen=${giftDiamondCount} - ATLANDI`);
            return null;
        }
    }

    // Eski format uyumluluğu: sayı ise direkt dön, obje ise power dön
    if (typeof matchVal === 'number') return matchVal;
    if (typeof matchVal === 'object' && matchVal.power) return matchVal.power;

    return matchVal;
}

// ─────────────────────────────────────────────────
// AYARLAR MODAL
// ─────────────────────────────────────────────────

function openGiftModal() {
    const container = document.getElementById('giftListContainer');
    if (container) {
        container.innerHTML = "";
        Object.keys(SCORE_GIFTS).forEach(giftName => {
            const val = SCORE_GIFTS[giftName];
            const power = typeof val === 'object' ? val.power : val;
            const dc = typeof val === 'object' ? (val.diamondCount || 0) : 0;
            addGiftInputRow(giftName, power, dc);
        });
    }

    fillCityDropdown();
    renderSpecialUserList();
    renderShieldList();
    renderAttackList();
    renderHukumdarList();
    renderArchivedLeaderboards(); // GEÇMİŞ LİSTESİNİ GÜNCELLE

    const countdownInput = document.getElementById('countdownDurationInput');
    const likeTargetInput = document.getElementById('likeTargetInput');
    const likePowerInput = document.getElementById('likePowerInput');
    const followEnabledInput = document.getElementById('followEnabledInput');
    const followPowerInput = document.getElementById('followPowerInput');

    if (countdownInput) countdownInput.value = GAME_CONFIG.countdownDuration;
    if (likeTargetInput) likeTargetInput.value = LIKE_CONFIG.targetLikes;
    if (likePowerInput) likePowerInput.value = LIKE_CONFIG.power;
    if (followEnabledInput) followEnabledInput.checked = FOLLOW_CONFIG.enabled;
    if (followPowerInput) followPowerInput.value = FOLLOW_CONFIG.power;

    // ⚔️ Yarışma Süresi
    const yarismaInput = document.getElementById('yarismaSuresiInput');
    if (yarismaInput) yarismaInput.value = GAME_CONFIG.yarismaSuresi || 60;

    // 📸 Photo Mode Checkbox
    const photoModeToggle = document.getElementById('photoModeToggle');
    if (photoModeToggle) photoModeToggle.checked = PHOTO_MODE;

    // 👤 Show Names Checkbox
    const showNamesToggle = document.getElementById('showNamesToggle');
    if (showNamesToggle) showNamesToggle.checked = SHOW_NAMES;

    const modal = document.getElementById('giftModal');
    if (modal) modal.style.display = 'flex';
}

function fillCityDropdown() {
    const select = document.getElementById('specCitySelect');
    if (!select) return;

    select.innerHTML = '<option value="">Şehir Seçiniz...</option>';
    const cities = Object.keys(getActivePaths()).sort((a, b) => a.localeCompare(b, 'tr'));

    cities.forEach(city => {
        const option = document.createElement('option');
        option.value = city;
        option.textContent = city;
        select.appendChild(option);
    });
}


function getGiftImage(giftName) {
    if (!giftName) return 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/gift_gray_placeholder~tplv-obj.png';

    // Try cache first
    let gift = availableGiftsCache.find(g => g.giftName.toLowerCase() === giftName.toLowerCase());

    // If not in memory, try LS
    if (!gift) {
        try {
            const cached = localStorage.getItem('tiktok_gifts_v2');
            if (cached) {
                const parsed = JSON.parse(cached);
                // Sync cache if empty
                if (availableGiftsCache.length === 0) availableGiftsCache = parsed.data;
                gift = parsed.data.find(g => g.giftName.toLowerCase() === giftName.toLowerCase());
            }
        } catch (e) { }
    }

    if (gift) {
        return gift.image.replace('~tplv-obj.png', '~tplv-obj.webp');
    }

    return 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/gift_gray_placeholder~tplv-obj.png';
}

function addGiftInputRow(name = "", score = "", diamondCount = 0) {
    const container = document.getElementById('giftListContainer');
    if (!container) return;

    const div = document.createElement('div');
    div.className = 'gift-row';
    const uniqueId = 'gift-btn-' + Date.now() + Math.random().toString(36).substr(2, 9);
    const imgUrl = getGiftImage(name);

    div.innerHTML = `
        <div style="flex: 2; display: flex; gap: 5px;">
            <input type="text" class="gift-name-inp input-field" placeholder="Hediye Seç (Tıkla)" value="${name}" 
                   data-diamond-count="${diamondCount}"
                   readonly onclick="openGiftSelector(this, '${uniqueId}')" 
                   style="flex: 1; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); padding: 12px; border-radius: 10px; color: white; cursor: pointer;">
            <button id="${uniqueId}" class="btn btn-secondary gift-select-btn" onclick="openGiftSelector(this.previousElementSibling, '${uniqueId}')" style="width: 50px; padding: 0; display: flex; align-items: center; justify-content: center; overflow: hidden;">
                <img src="${imgUrl}" style="width: 30px; height: 30px; object-fit: contain;">
            </button>
        </div>
        <input type="number" class="gift-score-inp input-field" placeholder="Puan" value="${score}" style="flex: 1; width: 80px; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); padding: 12px; border-radius: 10px; color: white;">
        <button class="btn btn-primary" onclick="this.parentElement.remove()" style="padding: 8px 15px;">X</button>
    `;
    container.appendChild(div);
}

function addNewGiftRow() {
    addGiftInputRow();
}

function renderSpecialUserList() {
    const div = document.getElementById('specialUserList');
    if (!div) return;

    div.innerHTML = "";
    Object.keys(SPECIAL_STARTS).forEach(user => {
        const row = document.createElement('div');
        row.style.cssText = 'display: flex; gap: 10px; margin: 10px 0; align-items: center;';
        row.innerHTML = `
            <span style="flex: 1;"><b>@${user}</b> ➔ ${SPECIAL_STARTS[user]}</span>
            <button class="btn btn-primary" onclick="removeSpecialUser('${user}')" style="padding: 8px 15px;">X</button>
        `;
        div.appendChild(row);
    });
}

function renderShieldList() {
    const div = document.getElementById('shieldListContainer');
    if (!div) return;

    div.innerHTML = "";
    Object.keys(SHIELD_GIFTS).forEach(gift => {
        const row = document.createElement('div');
        row.className = 'gift-row';
        const uniqueId = 'gift-btn-' + Date.now() + Math.random().toString(36).substr(2, 9);
        const imgUrl = getGiftImage(gift);

        row.innerHTML = `
            <div style="flex: 2; display: flex; gap: 5px;">
                <input type="text" class="shield-name-inp-new" value="${gift}" placeholder="Hediye Seç (Tıkla)"
                       readonly onclick="openGiftSelector(this, '${uniqueId}')"
                       style="flex: 1; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); padding: 12px; border-radius: 10px; color: white; cursor: pointer;">
                <button id="${uniqueId}" class="btn btn-secondary gift-select-btn" onclick="openGiftSelector(this.previousElementSibling, '${uniqueId}')" style="width: 50px; padding: 0; display: flex; align-items: center; justify-content: center; overflow: hidden;">
                    <img src="${imgUrl}" style="width: 30px; height: 30px; object-fit: contain;">
                </button>
            </div>
            <input type="number" class="shield-val-inp-new" value="${SHIELD_GIFTS[gift]}" readonly style="flex:1; width:80px; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); padding: 12px; border-radius: 10px; color: white;">
            <button class="btn btn-primary" onclick="removeShieldGift('${gift}')" style="padding: 8px 15px;">X</button>
        `;
        div.appendChild(row);
    });
}

function renderAttackList() {
    const div = document.getElementById('attackListContainer');
    if (!div) return;

    div.innerHTML = "";
    Object.keys(ATTACK_GIFTS).forEach(gift => {
        const row = document.createElement('div');
        row.className = 'gift-row';
        const uniqueId = 'gift-btn-' + Date.now() + Math.random().toString(36).substr(2, 9);
        const imgUrl = getGiftImage(gift);

        row.innerHTML = `
            <div style="flex: 2; display: flex; gap: 5px;">
                <input type="text" class="attack-name-inp-new" value="${gift}" placeholder="Hediye Seç (Tıkla)"
                       readonly onclick="openGiftSelector(this, '${uniqueId}')"
                       style="flex: 1; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); padding: 12px; border-radius: 10px; color: white; cursor: pointer;">
                <button id="${uniqueId}" class="btn btn-secondary gift-select-btn" onclick="openGiftSelector(this.previousElementSibling, '${uniqueId}')" style="width: 50px; padding: 0; display: flex; align-items: center; justify-content: center; overflow: hidden;">
                    <img src="${imgUrl}" style="width: 30px; height: 30px; object-fit: contain;">
                </button>
            </div>
            <input type="number" class="attack-val-inp-new" value="${ATTACK_GIFTS[gift]}" readonly style="flex:1; width:80px; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); padding: 12px; border-radius: 10px; color: white;">
            <button class="btn btn-primary" onclick="removeAttackGift('${gift}')" style="padding: 8px 15px;">X</button>
        `;
        div.appendChild(row);
    });
}

function addSpecialUser() {
    let u = document.getElementById('specUser').value.trim();
    if (u.startsWith('@')) u = u.substring(1);
    u = u.toLowerCase();

    const c = document.getElementById('specCitySelect').value;

    if (u && c) {
        SPECIAL_STARTS[u] = c;
        renderSpecialUserList();
        document.getElementById('specUser').value = "";
        document.getElementById('specCitySelect').value = "";
        showToast(`✅ ${u} → ${c} eklendi`);
    } else {
        showToast("⚠️ Lütfen kullanıcı adı ve şehir seçin");
    }
}

function removeSpecialUser(user) {
    delete SPECIAL_STARTS[user];
    renderSpecialUserList();
    showToast(`🗑️ @${user} silindi`);
}

function removeShieldGift(giftName) {
    delete SHIELD_GIFTS[giftName];
    renderShieldList();
    showToast(`🗑️ ${giftName} silindi`);
}

function removeAttackGift(giftName) {
    delete ATTACK_GIFTS[giftName];
    renderAttackList();
    showToast(`🗑️ ${giftName} silindi`);
}

function addShieldRow() {
    const div = document.getElementById('shieldListContainer');
    if (!div) return;

    const row = document.createElement('div');
    row.className = 'gift-row';
    const uniqueId = 'gift-btn-' + Date.now() + Math.random().toString(36).substr(2, 9);

    row.innerHTML = `
        <div style="flex: 2; display: flex; gap: 5px;">
            <input type="text" class="shield-name-inp-new" placeholder="Hediye Seç (Tıkla)" 
                   readonly onclick="openGiftSelector(this, '${uniqueId}')"
                   style="flex: 1; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); padding: 12px; border-radius: 10px; color: white; cursor: pointer;">
            <button id="${uniqueId}" class="btn btn-secondary gift-select-btn" onclick="openGiftSelector(this.previousElementSibling, '${uniqueId}')" style="width: 50px; padding: 0; display: flex; align-items: center; justify-content: center; overflow: hidden;">
                <img src="https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/gift_gray_placeholder~tplv-obj.png" style="width: 30px; height: 30px; object-fit: contain;">
            </button>
        </div>
        <input type="number" class="shield-val-inp-new" placeholder="Güç" value="1" style="flex:1; width:80px; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); padding: 12px; border-radius: 10px; color: white;">
        <button class="btn btn-primary" onclick="this.parentElement.remove()" style="padding: 8px 15px;">X</button>
    `;
    div.appendChild(row);
}

function addAttackRow() {
    const div = document.getElementById('attackListContainer');
    if (!div) return;

    const row = document.createElement('div');
    row.className = 'gift-row';
    const uniqueId = 'gift-btn-' + Date.now() + Math.random().toString(36).substr(2, 9);

    row.innerHTML = `
        <div style="flex: 2; display: flex; gap: 5px;">
            <input type="text" class="attack-name-inp-new" placeholder="Hediye Seç (Tıkla)" 
                   readonly onclick="openGiftSelector(this, '${uniqueId}')"
                   style="flex: 1; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); padding: 12px; border-radius: 10px; color: white; cursor: pointer;">
            <button id="${uniqueId}" class="btn btn-secondary gift-select-btn" onclick="openGiftSelector(this.previousElementSibling, '${uniqueId}')" style="width: 50px; padding: 0; display: flex; align-items: center; justify-content: center; overflow: hidden;">
                <img src="https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/gift_gray_placeholder~tplv-obj.png" style="width: 30px; height: 30px; object-fit: contain;">
            </button>
        </div>
        <input type="number" class="attack-val-inp-new" placeholder="Güç" value="1" style="flex:1; width:80px; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); padding: 12px; border-radius: 10px; color: white;">
        <button class="btn btn-primary" onclick="this.parentElement.remove()" style="padding: 8px 15px;">X</button>
    `;
    div.appendChild(row);
}
function saveGiftSettings() {
    console.log('💾 Ayarlar kaydediliyor...');

    // ÖZEL HEDİYELER (PUAN)
    const gRows = document.querySelectorAll('#giftListContainer .gift-row');
    let newGifts = {};

    gRows.forEach((row, index) => {
        const nameInput = row.querySelector('.gift-name-inp');
        const scoreInput = row.querySelector('.gift-score-inp');

        if (nameInput && scoreInput) {
            const name = nameInput.value.trim();
            const score = parseInt(scoreInput.value);
            const dc = parseInt(nameInput.getAttribute('data-diamond-count')) || 0;

            if (name && !isNaN(score) && score > 0) {
                newGifts[name] = { power: score, diamondCount: dc };
            }
        }
    });

    SCORE_GIFTS = newGifts;

    // KALKAN HEDİYELERİ
    let newShields = {};
    const shieldRows = document.querySelectorAll('#shieldListContainer .gift-row');

    shieldRows.forEach(row => {
        const nameInput = row.querySelector('.shield-name-inp-new');
        const valInput = row.querySelector('.shield-val-inp-new');

        if (nameInput && valInput) {
            const name = nameInput.value.trim();
            const val = parseInt(valInput.value);
            if (name && !isNaN(val)) {
                newShields[name] = val;
            }
        }
    });
    SHIELD_GIFTS = newShields;

    // SALDIRI HEDİYELERİ
    let newAttacks = {};
    const attackRows = document.querySelectorAll('#attackListContainer .gift-row');

    attackRows.forEach(row => {
        const nameInput = row.querySelector('.attack-name-inp-new');
        const valInput = row.querySelector('.attack-val-inp-new');

        if (nameInput && valInput) {
            const name = nameInput.value.trim();
            const val = parseInt(valInput.value);
            if (name && !isNaN(val)) {
                newAttacks[name] = val;
            }
        }
    });
    ATTACK_GIFTS = newAttacks;

    // LIKE CONFIG
    const likeT = parseInt(document.getElementById('likeTargetInput').value);
    const likeP = parseInt(document.getElementById('likePowerInput').value);
    if (!isNaN(likeT) && !isNaN(likeP)) {
        LIKE_CONFIG = { targetLikes: likeT, power: likeP };
    }

    // COUNTDOWN CONFIG
    const duration = parseInt(document.getElementById('countdownDurationInput').value);
    if (!isNaN(duration) && duration > 0) {
        GAME_CONFIG.countdownDuration = duration;
    }

    // FOLLOW CONFIG
    const followEnabled = document.getElementById('followEnabledInput').checked;
    let followPower = parseInt(document.getElementById('followPowerInput').value);

    if (isNaN(followPower) || followPower < 1) {
        followPower = 1; // Hatalı giriş varsa 1 yap
    }

    FOLLOW_CONFIG = { enabled: followEnabled, power: followPower };

    // LOCALSTORAGE'A KAYDET
    localStorage.setItem('ozelHediyeler', JSON.stringify(SCORE_GIFTS));
    localStorage.setItem('specialStarts', JSON.stringify(SPECIAL_STARTS));
    localStorage.setItem('kalkanHediyeleri', JSON.stringify(SHIELD_GIFTS));
    localStorage.setItem('saldiriHediyeleri', JSON.stringify(ATTACK_GIFTS));
    localStorage.setItem('likeConfig', JSON.stringify(LIKE_CONFIG));
    localStorage.setItem('gameConfig', JSON.stringify(GAME_CONFIG));
    localStorage.setItem('followConfig', JSON.stringify(FOLLOW_CONFIG));

    // 📸 Photo Mode Kaydet
    const pMode = document.getElementById('photoModeToggle').checked;
    if (pMode !== PHOTO_MODE) {
        PHOTO_MODE = pMode;
        localStorage.setItem('photoMode', JSON.stringify(PHOTO_MODE));
        // Mod değiştiğinde tüm haritayı güncelle
        refreshAllProvincesVisuals();
    }

    const modal = document.getElementById('giftModal');
    if (modal) modal.style.display = 'none';

    showToast("✅ Ayarlar kaydedildi!");
}

function openTab(tabName) {
    const contents = document.querySelectorAll('.tab-content');
    contents.forEach(c => c.classList.remove('active'));

    const btns = document.querySelectorAll('.tab-btn');
    btns.forEach(b => b.classList.remove('active'));

    const selectedTab = document.getElementById(tabName);
    if (selectedTab) selectedTab.classList.add('active');

    const clickedBtn = Array.from(btns).find(b => b.getAttribute('onclick').includes(tabName));
    if (clickedBtn) clickedBtn.classList.add('active');
}

// ─────────────────────────────────────────────────
// HÜKÜMDAR LİSTESİNİ SIFIRLA
// ─────────────────────────────────────────────────

// ─────────────────────────────────────────────────
// HÜKÜMDAR LİSTESİNİ SIFIRLA VE ARŞİVLE
// ─────────────────────────────────────────────────

function resetLeaderboard() {
    if (!confirm('Hükümdar listesini tamamen sıfırlamak istediğinize emin misiniz? Mevcut liste arşive taşınacak.')) {
        return;
    }

    // Her zaman en güncel veriyi al
    hukumdarlar = JSON.parse(localStorage.getItem('hukumdarListesi')) || [];

    if (hukumdarlar.length > 0) {
        // Listeyi puana göre sırala (Büyükten küçüğe)
        hukumdarlar.sort((a, b) => b.sayi - a.sayi);

        // Arşive ekle
        let archives = JSON.parse(localStorage.getItem('leaderboardArchive')) || [];
        archives.unshift({
            date: new Date().toLocaleString('tr-TR'),
            list: hukumdarlar
        });
        localStorage.setItem('leaderboardArchive', JSON.stringify(archives));
        showToast('🗑️ Hükümdar listesi sıfırlandı ve arşivlendi!');
    } else {
        showToast('🗑️ Liste boş olduğu için arşivlenmedi.');
    }

    hukumdarlar = [];
    localStorage.setItem('hukumdarListesi', JSON.stringify(hukumdarlar));
    updateLeadersTicker();
    renderArchivedLeaderboards(); // Arşiv sekmesini güncelle
}

function renderArchivedLeaderboards() {
    // index.html'deki ID'yi kontrol ettik: archivedLeaderboardsContainer
    const container = document.getElementById('archivedLeaderboardsContainer');
    if (!container) return;

    let archives = JSON.parse(localStorage.getItem('leaderboardArchive')) || [];
    container.innerHTML = '';

    if (archives.length === 0) {
        container.innerHTML = '<div style="text-align:center; color:#888; padding:20px;">Henüz arşivlenmiş liste yok.</div>';
        return;
    }

    archives.forEach((item, index) => {
        const div = document.createElement('div');
        div.className = 'archive-item';
        div.style.cssText = 'background: rgba(255,255,255,0.05); margin-bottom: 10px; padding: 10px; border-radius: 8px; cursor: pointer;';
        div.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center;" onclick="toggleArchiveDetails(${index})">
                <span style="font-weight:bold;">📅 ${item.date}</span>
                <span>${item.list.length} Hükümdar ▼</span>
            </div>
            <div id="archive-details-${index}" style="display:none; margin-top:10px; border-top:1px solid rgba(255,255,255,0.1); padding-top:10px;">
                ${item.list.sort((a, b) => b.sayi - a.sayi).map((h, i) => `
                    <div style="display:flex; justify-content:space-between; font-size:14px; margin-bottom:4px;">
                        <span>${i + 1}. ${h.takim}</span>
                        <span style="color:#ffd700;">${h.sayi} 🏆</span>
                    </div>
                `).join('')}
            </div>
        `;
        container.appendChild(div);
    });
}

function resetArchives() {
    if (!confirm('Tüm geçmiş kayıtları silmek istediğinize emin misiniz? Bu işlem geri alınamaz.')) {
        return;
    }

    localStorage.removeItem('leaderboardArchive');
    renderArchivedLeaderboards();
    showToast('🗑️ Tüm arşiv temizlendi!');
}

function toggleArchiveDetails(index) {
    const details = document.getElementById(`archive-details-${index}`);
    if (details) {
        details.style.display = details.style.display === 'none' ? 'block' : 'none';
    }
}

// ─────────────────────────────────────────────────
// HARİTA SINIRLARI
// ─────────────────────────────────────────────────

function toggleMapBorders(show) {
    SHOW_BORDERS = show;
    localStorage.setItem('showBorders', JSON.stringify(SHOW_BORDERS));
    updateMapBordersState();
}

function updateMapBordersState() {
    const paths = document.querySelectorAll('#turkey-map path');
    const mapSvg = document.getElementById('turkey-map');

    if (SHOW_BORDERS) {
        mapSvg.classList.add('show-borders');
    } else {
        mapSvg.classList.remove('show-borders');
    }

    paths.forEach(path => {
        // İllerin sınırları
        if (path.classList.contains('province') || path.id.startsWith('province-')) {
            if (SHOW_BORDERS) {
                // Eğer sahipli ise ve bir rengi varsa, o rengi koru ama görünür yap
                // Eğer rengi yoksa (boşsa) beyaz yap
                if (!path.style.stroke || path.style.stroke === 'none') {
                    path.style.stroke = '#ffffff';
                }
                path.style.strokeWidth = '1px';
                path.style.strokeOpacity = '0.5';

                // Dolu iller için (kullanıcı rengi varsa)
                if (path.classList.contains('claimed')) {
                    // User color zaten assignProvinceToUser'da atanıyor.
                    // Sadece stroke'u none yapmamamız gerek.
                    path.style.strokeWidth = '1.5px';
                    path.style.strokeOpacity = '0.8';
                }
            } else {
                // Eğer kapalıysa, sadece User Border Group (dış sınırlar) kalsın.
                // İl sınırlarını gizle.
                path.style.stroke = 'none';
            }
        }
    });
}

// ─────────────────────────────────────────────────
// HÜKÜMDARLIK EKLE/DÜZENLE
// ─────────────────────────────────────────────────

// ─────────────────────────────────────────────────
// AVATAR BASE64 DÖNÜŞÜM YARDIMCISI
// ─────────────────────────────────────────────────

async function convertImageToBase64(url) {
    if (!url) return null;

    // Zaten base64 ise direkt dön
    if (url.startsWith('data:image')) return url;

    try {
        // Proxy üzerinden veya direkt çekmeyi dene
        // TikTok CDN genelde CORS sorunu çıkarmaz ama garanti olsun diye
        const fetchUrl = url.includes('tiktokcdn') ? url : `${API_URL}/api/proxy-image?url=${encodeURIComponent(url)}`;

        const response = await fetch(fetchUrl);
        const blob = await response.blob();

        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        });
    } catch (error) {
        console.error('Base64 dönüşüm hatası:', error);
        return null;
    }
}

// ─────────────────────────────────────────────────
// HÜKÜMDAR LİSTESİ AVATAR YENİLEME (Event-Driven)
// ─────────────────────────────────────────────────

async function refreshLeaderboardAvatar(username, newUrl) {
    if (!username) return;

    // Hükümdar listesini kontrol et
    let hukumdarlar = JSON.parse(localStorage.getItem('hukumdarListesi')) || [];
    let target = hukumdarlar.find(h => h.id === username || h.takim === username);

    if (target) {
        // 🖼️ TikWM'den avatar URL'ini al (Base64 yerine direkt URL)
        try {
            const tikwmResp = await fetch(`${API_URL}/api/tikwm/user/${username}`, {
                signal: AbortSignal.timeout(10000)
            });
            if (tikwmResp.ok) {
                const tikwmData = await tikwmResp.json();
                if (tikwmData.avatar && target.avatar !== tikwmData.avatar) {
                    console.log(`🔄 Hükümdar avatarı yenilendi (TikWM): ${username}`);
                    target.avatar = tikwmData.avatar;

                    // Kaydet ve güncelle
                    localStorage.setItem('hukumdarListesi', JSON.stringify(hukumdarlar));
                    updateLeadersTicker();

                    // Varsa DOM'daki resmi de güncelle
                    const allImages = document.querySelectorAll(`img[alt="${username}"]`);
                    allImages.forEach(img => img.src = tikwmData.avatar);
                }
                return; // TikWM başarılı, çık
            }
        } catch (e) {
            console.log(`⚠️ TikWM avatar hatası (${username}):`, e.message);
        }

        // TikWM başarısız olursa gelen URL'yi direkt kullan (base64'e çevirme)
        if (newUrl && !newUrl.startsWith('data:') && target.avatar !== newUrl) {
            console.log(`🔄 Hükümdar avatarı yenilendi (Direkt URL): ${username}`);
            target.avatar = newUrl;
            localStorage.setItem('hukumdarListesi', JSON.stringify(hukumdarlar));
            updateLeadersTicker();
        }
    }
}

async function addHukumdar() {
    const usernameInput = document.getElementById('hukumdarUsername');
    const countInput = document.getElementById('hukumdarCount');

    if (!usernameInput || !countInput) return;

    let username = usernameInput.value.trim();
    if (!username) {
        showToast('⚠️ Lütfen kullanıcı adı girin!');
        return;
    }

    // @ işaretini kaldır
    if (username.startsWith('@')) {
        username = username.substring(1);
    }
    username = username.toLowerCase();

    const count = parseInt(countInput.value);
    if (isNaN(count)) {
        showToast('⚠️ Geçerli bir sayı girin!');
        return;
    }

    showToast(`⏳ ${username} bilgileri alınıyor...`);

    // AVATAR ÇEKME İŞLEMİ (Her durumda güncelleyelim)
    let avatar = `https://api.dicebear.com/7.x/avataaars/svg?seed=${username}&backgroundColor=b6e3f4,c0aede,d1d4f9&size=512`;

    try {
        const response = await fetch(`${API_URL}/api/tiktok/user/${username}`, {
            signal: AbortSignal.timeout(5000)
        });

        if (response.ok) {
            const userData = await response.json();
            let rawAvatar = userData.avatar || userData.profilePicture;

            if (rawAvatar && rawAvatar.includes('100x100')) {
                rawAvatar = rawAvatar.replace('100x100', '720x720');
            }

            if (rawAvatar) {
                avatar = rawAvatar;
            }
        }
    } catch (e) {
        console.log('Avatar API hatası:', e);
        // Hata durumunda varolan bir avatar varsa onu korumak için aşağıda kontrol yapacağız
    }

    // localStorage'dan mevcut listeyi al
    hukumdarlar = JSON.parse(localStorage.getItem('hukumdarListesi')) || [];

    let hukumdar = hukumdarlar.find(h => h.id === username || h.takim === username);

    if (hukumdar) {
        // Mevcut kullanıcı
        hukumdar.sayi = Math.max(0, hukumdar.sayi + count);

        // Eğer yeni çekilen avatar dicebear Değilse güncelle, veya mevcut avatar dicebear ise güncelle
        if (!avatar.includes('dicebear') || (hukumdar.avatar && hukumdar.avatar.includes('dicebear'))) {
            // ✅ BASE64 OLARAK KAYDET
            convertImageToBase64(avatar).then(base64 => {
                if (base64) {
                    hukumdar.avatar = base64;
                    localStorage.setItem('hukumdarListesi', JSON.stringify(hukumdarlar));
                    updateLeadersTicker();
                }
            });
            // Şimdilik URL koy (dönüşüm bitene kadar)
            if (!hukumdar.avatar || !hukumdar.avatar.startsWith('data:image')) {
                hukumdar.avatar = avatar;
            }
        } else if (!hukumdar.avatar) {
            // ✅ BASE64 OLARAK KAYDET
            convertImageToBase64(avatar).then(base64 => {
                if (base64) {
                    hukumdar.avatar = base64;
                    localStorage.setItem('hukumdarListesi', JSON.stringify(hukumdarlar));
                    updateLeadersTicker();
                }
            });
            hukumdar.avatar = avatar;
        }

        if (hukumdar.sayi <= 0) {
            hukumdarlar = hukumdarlar.filter(h => h.id !== username && h.takim !== username);
            showToast(`🗑️ ${username} hükümdarlığı silindi!`);
        } else {
            const msg = count > 0 ? `+${count} eklendi` : `${count} çıkarıldı`;
            showToast(`✅ ${username} güncellendi: ${msg} (Toplam: ${hukumdar.sayi})`);
        }
    } else {
        // Yeni kullanıcı
        if (count <= 0) {
            showToast('⚠️ Yeni kullanıcı için pozitif sayı girmelisiniz!');
            return;
        }

        const newHukumdar = {
            id: username,
            takim: username,
            sayi: count,
            avatar: avatar,
            renk: getRandomColor()
        };

        hukumdarlar.push(newHukumdar);

        // ✅ BASE64 CONVERT VE KAYDET
        convertImageToBase64(avatar).then(base64 => {
            if (base64) {
                newHukumdar.avatar = base64;
                localStorage.setItem('hukumdarListesi', JSON.stringify(hukumdarlar));
                updateLeadersTicker();
            }
        });

        showToast(`✅ ${username} başarıyla eklendi!`);
    }

    // localStorage'a kaydet
    localStorage.setItem('hukumdarListesi', JSON.stringify(hukumdarlar));

    // Input'ları temizle
    usernameInput.value = '';
    countInput.value = '1';

    // Listeyi güncelle
    renderHukumdarList();
    updateLeadersTicker();
}

const pendingAvatarRepairs = new Set();

async function repairHukumdarAvatar(username) {
    if (pendingAvatarRepairs.has(username)) return;
    pendingAvatarRepairs.add(username);

    console.log(`🔧 Avatar onarılıyor (TikWM): ${username}`);

    try {
        // 🖼️ TikWM'den dene (daha hızlı ve güvenilir)
        const tikwmResp = await fetch(`${API_URL}/api/tikwm/user/${username}`, {
            signal: AbortSignal.timeout(10000)
        });
        if (tikwmResp.ok) {
            const tikwmData = await tikwmResp.json();
            if (tikwmData.avatar) {
                const list = JSON.parse(localStorage.getItem('hukumdarListesi')) || [];
                let updated = false;

                const newList = list.map(item => {
                    if ((item.id === username || item.takim === username) && (!item.avatar || item.avatar.includes('pravatar') || item.avatar.startsWith('data:'))) {
                        item.avatar = tikwmData.avatar;
                        updated = true;
                    }
                    return item;
                });

                if (updated) {
                    localStorage.setItem('hukumdarListesi', JSON.stringify(newList));
                    console.log(`✅ Avatar onarıldı (TikWM): ${username}`);
                    avatarCache[username] = { highRes: tikwmData.avatar, lowRes: tikwmData.avatar };
                    renderHukumdarList();
                }
                return; // TikWM başarılı
            }
        }

        // TikWM başarısızsa /api/tiktok/user üzerinden tekrar dene (artık o da TikWM kullanıyor)
        console.log(`⚠️ TikWM direkt başarısız, API üzerinden deneniyor: ${username}`);
        const response = await fetch(`${API_URL}/api/tiktok/user/${username}`);
        if (response.ok) {
            const data = await response.json();
            if (data.avatar && !data.avatar.includes('test_avatar')) {
                const list = JSON.parse(localStorage.getItem('hukumdarListesi')) || [];
                let updated = false;

                const newList = list.map(item => {
                    if ((item.id === username || item.takim === username) && (!item.avatar || item.avatar.includes('pravatar') || item.avatar.startsWith('data:'))) {
                        item.avatar = data.avatar;
                        updated = true;
                    }
                    return item;
                });

                if (updated) {
                    localStorage.setItem('hukumdarListesi', JSON.stringify(newList));
                    console.log(`✅ Avatar onarıldı (API fallback): ${username}`);
                    avatarCache[username] = { highRes: data.avatar, lowRes: data.avatar };
                    renderHukumdarList();
                }
            }
        }
    } catch (e) {
        console.error(`❌ Avatar onarım hatası (${username}):`, e);
    } finally {
        setTimeout(() => pendingAvatarRepairs.delete(username), 60000);
    }
}

function renderHukumdarList() {
    const div = document.getElementById('hukumdarList');
    if (!div) return;

    const hukumdarlar = JSON.parse(localStorage.getItem('hukumdarListesi')) || [];
    const sirali = [...hukumdarlar].sort((a, b) => b.sayi - a.sayi);

    div.innerHTML = '';

    if (sirali.length === 0) {
        div.innerHTML = '<div style="text-align: center; color: var(--text-secondary); padding: 20px;">Henüz hükümdar yok</div>';
        return;
    }

    sirali.forEach((h, index) => {
        let displayAvatar = h.avatar;

        // Missing or Placeholder? Trigger Repair
        if (!displayAvatar || displayAvatar === 'null' || displayAvatar.includes('pravatar')) {
            displayAvatar = 'https://i.pravatar.cc/150'; // Show placeholder while fetching
            repairHukumdarAvatar(h.id || h.takim);
        }

        // 📸 LİSTELERDE DAİMA 100x100 (DÜŞÜK ÇÖZÜNÜRLÜK) KULLAN
        if (displayAvatar && displayAvatar.includes('720x720')) {
            displayAvatar = displayAvatar.replace('720x720', '100x100');
        }

        const row = document.createElement('div');
        row.style.cssText = 'display: flex; gap: 10px; margin: 10px 0; align-items: center; padding: 10px; background: rgba(255,255,255,0.05); border-radius: 8px;';
        row.innerHTML = `
            <img src="${displayAvatar}" style="width: 40px; height: 40px; border-radius: 50%; object-fit: cover; border: 2px solid ${h.renk || '#4fc3f7'};" onerror="this.src='https://i.pravatar.cc/150'">
            <span style="flex: 1;"><b>${h.takim || h.id}</b> - ${h.sayi} 🏆</span>
            <button class="btn btn-primary" onclick="changeHukumdarScore('${h.id || h.takim}', 1)" style="padding: 8px 15px; background: linear-gradient(135deg, #2ecc71, #27ae60); margin-right: 5px;">+</button>
            <button class="btn btn-primary" onclick="changeHukumdarScore('${h.id || h.takim}', -1)" style="padding: 8px 15px; background: linear-gradient(135deg, #f39c12, #d35400); margin-right: 5px;">-</button>
            <button class="btn btn-primary" onclick="removeHukumdar('${h.id || h.takim}')" style="padding: 8px 15px; background: linear-gradient(135deg, #e74c3c, #c0392b);">X</button>
        `;
        div.appendChild(row);
    });
}

function removeHukumdar(username) {
    if (!confirm(`${username} hükümdarlığını silmek istediğinize emin misiniz?`)) {
        return;
    }

    let hukumdarlar = JSON.parse(localStorage.getItem('hukumdarListesi')) || [];
    hukumdarlar = hukumdarlar.filter(h => h.id !== username && h.takim !== username);
    localStorage.setItem('hukumdarListesi', JSON.stringify(hukumdarlar));

    renderHukumdarList();
    updateLeadersTicker();
    showToast(`🗑️ ${username} hükümdarlığı silindi!`);
}

function changeHukumdarScore(username, delta) {
    let hukumdarlar = JSON.parse(localStorage.getItem('hukumdarListesi')) || [];
    let hukumdar = hukumdarlar.find(h => h.id === username || h.takim === username);

    if (hukumdar) {
        hukumdar.sayi += delta;

        // Eğer sayı 0 veya altına düşerse silme opsiyonu eklenebilir, şimdilik sadece azaltıyoruz.
        // Kullanıcı 0'ın altına düşürmek isteyebilir mi? Negatif skora izin verelim mi?
        // Genelde oyunlarda skor 0'ın altına düşmez ama manuel ayar olduğu için izin verelim.
        // Veya 0 olunca silsin mi? Remove butonu var zaten.

        if (hukumdar.sayi <= 0) {
            if (confirm(`${username} skoru ${hukumdar.sayi} oldu. Listeden silinsin mi?`)) {
                hukumdarlar = hukumdarlar.filter(h => h.id !== username && h.takim !== username);
            }
        }

        localStorage.setItem('hukumdarListesi', JSON.stringify(hukumdarlar));
        renderHukumdarList();
        updateLeadersTicker();

        const action = delta > 0 ? "arttırıldı" : "azaltıldı";
        showToast(`✅ ${username} skoru ${action}! Yeni skor: ${hukumdar.sayi}`);
    }
}

// ─────────────────────────────────────────────────
// İÇ SINIRLARI GİZLE - AYNI KULLANICININ İLLERİ ARASI
// ─────────────────────────────────────────────────

function hideInnerBorders() {
    // EĞER SINIRLARI GÖSTER AÇIKSA, İÇ SINIRLARI GİZLEME!
    if (SHOW_BORDERS) return;

    // Sahipli tüm illerin iç çizgilerini kaldır
    Object.entries(claimedProvinces).forEach(([ilAdi, ilData]) => {
        const safeId = getSafeId(ilAdi);
        const provinceEl = document.getElementById(`province-${safeId}`);
        if (!provinceEl) return;

        // İç sınırları tamamen kaldır
        provinceEl.style.stroke = 'none';
        provinceEl.style.strokeWidth = '0';
    });

    // Aynı kullanıcının komşu illeri arasındaki sınırları gizle
    Object.entries(claimedProvinces).forEach(([ilAdi, ilData]) => {
        const safeId = getSafeId(ilAdi);
        const provinceEl = document.getElementById(`province-${safeId}`);
        if (!provinceEl) return;

        const username = ilData.username;

        // Bu ilin komşularını kontrol et
        const komsular = getNeighbors(ilAdi);

        let ayniKullaniciKomsular = komsular.filter(komsuIl => {
            return claimedProvinces[komsuIl] &&
                claimedProvinces[komsuIl].username === username;
        });

        // Eğer tüm komşular aynı kullanıcıya aitse, sınırı tamamen gizle
        if (ayniKullaniciKomsular.length === komsular.length && komsular.length > 0) {
            provinceEl.style.strokeWidth = '0.5';
            provinceEl.style.strokeOpacity = '0.2';
        }
        // Bazı komşular aynıysa, ince çizgi
        else if (ayniKullaniciKomsular.length > 0) {
            provinceEl.style.strokeWidth = '0.8';
            provinceEl.style.strokeOpacity = '0.4';
        }
    });
}

// Komşu illeri bul (basit mesafe hesabı)
function getNeighbors(ilAdi) {
    const safeId = getSafeId(ilAdi);
    const provinceEl = document.getElementById(`province-${safeId}`);
    if (!provinceEl) return [];

    const bbox = provinceEl.getBBox();
    const center = {
        x: bbox.x + bbox.width / 2,
        y: bbox.y + bbox.height / 2
    };

    const komsular = [];
    const THRESHOLD = 80; // Komşuluk mesafe eşiği

    Object.keys(getActivePaths()).forEach(digerIl => {
        if (digerIl === ilAdi) return;

        const digerSafeId = getSafeId(digerIl);
        const digerEl = document.getElementById(`province-${digerSafeId}`);
        if (!digerEl) return;

        const digerBbox = digerEl.getBBox();
        const digerCenter = {
            x: digerBbox.x + digerBbox.width / 2,
            y: digerBbox.y + digerBbox.height / 2
        };

        const mesafe = Math.sqrt(
            Math.pow(center.x - digerCenter.x, 2) +
            Math.pow(center.y - digerCenter.y, 2)
        );

        if (mesafe < THRESHOLD) {
            komsular.push(digerIl);
        }
    });

    return komsular;
}


// ─────────────────────────────────────────────────
// BORDER UPDATE
// ─────────────────────────────────────────────────

function updateAllBorders() {
    const userProvinces = {};

    Object.entries(claimedProvinces).forEach(([provinceName, data]) => {
        if (!userProvinces[data.username]) {
            userProvinces[data.username] = {
                provinces: [],
                color: data.color,
                avatar: data.avatar || 'https://i.pravatar.cc/150',
                displayName: data.displayName // ✅ Display Name eklendi
            };
        }
        userProvinces[data.username].provinces.push(provinceName);
    });

    document.querySelectorAll('.user-border-group').forEach(el => el.remove());
    document.querySelectorAll('.username-label').forEach(el => el.remove());

    // ✅ YENİ: İç sınırları gizle
    hideInnerBorders();

    Object.entries(userProvinces).forEach(([username, data]) => {
        createUserBorderGroup(username, data.provinces, data.color, data.avatar, data.displayName);
    });
}

function createUserBorderGroup(username, provinceNames, color, avatarUrl, displayName) {
    const svg = document.getElementById('turkey-map');
    const provincesGroup = document.getElementById('provinces-group');

    const borderGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    borderGroup.setAttribute('class', 'user-border-group');
    borderGroup.setAttribute('data-username', username);

    // 📸 FOTOĞRAFLI MOD KAPALIYSE 100x100'E ZORLA
    if (!PHOTO_MODE && avatarUrl && typeof avatarUrl === 'string' && avatarUrl.includes('720x720')) {
        avatarUrl = avatarUrl.replace('720x720', '100x100');
    }

    // NULL CHECK - Fallback
    if (!avatarUrl || avatarUrl === 'null' || avatarUrl === 'undefined') {
        avatarUrl = 'https://i.pravatar.cc/150';
    }

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

    // 1. ÖNCE TOPLAM ALANI HESAPLA (Tek Döngü)
    provinceNames.forEach(provinceName => {
        const safeId = getSafeId(provinceName);
        const provinceEl = document.getElementById(`province-${safeId}`);
        if (!provinceEl) return;

        const bbox = provinceEl.getBBox();

        minX = Math.min(minX, bbox.x);
        minY = Math.min(minY, bbox.y);
        maxX = Math.max(maxX, bbox.x + bbox.width);
        maxY = Math.max(maxY, bbox.y + bbox.height);
    });

    // 2. SONRA SINIRLARI ÇİZ VE RESİMLERİ GÜNCELLE
    provinceNames.forEach(provinceName => {
        const safeId = getSafeId(provinceName);
        const provinceEl = document.getElementById(`province-${safeId}`);
        if (!provinceEl) return;

        const pathData = provinceEl.getAttribute('d');

        const borderPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        borderPath.setAttribute('d', pathData);
        borderPath.setAttribute('fill', 'none');
        borderPath.setAttribute('stroke', color);
        borderPath.setAttribute('stroke-width', '5');
        borderPath.style.pointerEvents = 'none';

        borderGroup.appendChild(borderPath);

        // ✅ GÖRSEL GÜNCELLEME: Fotoğraflı Moddaysa, tüm resimleri toplam Bbox'a göre güncelle
        if (PHOTO_MODE) {
            const imgEl = document.getElementById(`img-${safeId}`);
            if (imgEl) {
                // Resmi tüm alana yayacak şekilde güncelle
                imgEl.setAttribute('x', minX);
                imgEl.setAttribute('y', minY);
                imgEl.setAttribute('width', maxX - minX);
                imgEl.setAttribute('height', maxY - minY);
                imgEl.setAttribute('preserveAspectRatio', 'none'); // Genişlet/Daralt
            }
        }
    });

    const maskId = `mask-user-${getSafeId(username)}`;
    const defs = document.getElementById('svg-defs');

    const existingMask = document.getElementById(maskId);
    if (existingMask) existingMask.remove();

    const mask = document.createElementNS('http://www.w3.org/2000/svg', 'mask');
    mask.setAttribute('id', maskId);

    const maskBg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    maskBg.setAttribute('x', '-100');
    maskBg.setAttribute('y', '-100');
    maskBg.setAttribute('width', '1200');
    maskBg.setAttribute('height', '800');
    maskBg.setAttribute('fill', 'white');
    mask.appendChild(maskBg);

    provinceNames.forEach(provinceName => {
        const safeId = getSafeId(provinceName);
        const provinceEl = document.getElementById(`province-${safeId}`);
        if (!provinceEl) return;

        const pathData = provinceEl.getAttribute('d');
        const maskPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        maskPath.setAttribute('d', pathData);
        maskPath.setAttribute('fill', 'black');
        maskPath.setAttribute('stroke', 'black');
        maskPath.setAttribute('stroke-width', '2');
        mask.appendChild(maskPath);
    });

    defs.appendChild(mask);
    borderGroup.setAttribute('mask', `url(#${maskId})`);
    provincesGroup.parentNode.insertBefore(borderGroup, provincesGroup);

    // ─────────────────────────────────────────────────
    // İSİM YAZISI EKLE - TEK İSİM TÜM TOPRAKLAR İÇİN
    // ─────────────────────────────────────────────────

    // Önceki isim yazısını kaldır
    const existingLabel = document.getElementById(`label-${getSafeId(username)}`);
    if (existingLabel) existingLabel.remove();

    // 👤 İSİMLER KAPALIYSA LABEL EKLEME
    if (!SHOW_NAMES) return;

    // Toplam alan hesapla
    const totalWidth = maxX - minX;
    const totalHeight = maxY - minY;
    const totalArea = totalWidth * totalHeight;

    // Font boyutu alan ile orantılı (min 6, max 28)
    const fontSize = Math.max(6, Math.min(28, Math.sqrt(totalArea) / 10));

    // Merkez nokta
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;

    // Kullanıcı bilgisini al
    const userData = claimedProvinces[provinceNames[0]];
    // ✅ KULLANICI ADI YERİNE TAKMA AD (DISPLAY NAME)
    let labelText = displayName || userData.displayName || username;

    // Eğer displayName yoksa @username yap
    if (!labelText || labelText === username) {
        labelText = `@${username}`;
    }

    const displayUsername = labelText;

    // İsim yazısı grubu
    const labelGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    labelGroup.setAttribute('id', `label-${getSafeId(username)}`);
    labelGroup.setAttribute('class', 'username-label');
    labelGroup.style.pointerEvents = 'none';

    // 1. İSİM YAZISI (MERKEZE)
    const textY = centerY - (fontSize * 0.3);

    // Yazı gölgesi (okunabilirlik için)
    const textShadow = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    textShadow.setAttribute('x', centerX + 1);
    textShadow.setAttribute('y', textY + 1);
    textShadow.setAttribute('text-anchor', 'middle');
    textShadow.setAttribute('dominant-baseline', 'middle');
    textShadow.setAttribute('font-size', fontSize);
    textShadow.setAttribute('font-family', 'Arial Black, sans-serif');
    textShadow.setAttribute('font-weight', '900');
    textShadow.setAttribute('fill', '#000000');
    textShadow.setAttribute('stroke', '#000000');
    textShadow.setAttribute('stroke-width', '3');
    textShadow.setAttribute('paint-order', 'stroke fill');
    textShadow.textContent = displayUsername;
    labelGroup.appendChild(textShadow);

    // Ana yazı
    const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    text.setAttribute('x', centerX);
    text.setAttribute('y', textY);
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('dominant-baseline', 'middle');
    text.setAttribute('font-size', fontSize);
    text.setAttribute('font-family', 'Arial Black, sans-serif');
    text.setAttribute('font-weight', '900');
    text.setAttribute('fill', 'white');
    text.textContent = displayUsername;
    labelGroup.appendChild(text);

    // 2. TOPRAK SAYISI (İSMİN ALTINA)
    const countY = textY + fontSize * 1.2;
    const countFontSize = fontSize * 0.7;
    const countText = `${provinceNames.length} toprak`;

    // Sayı gölgesi
    const countShadow = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    countShadow.setAttribute('x', centerX + 1);
    countShadow.setAttribute('y', countY + 1);
    countShadow.setAttribute('text-anchor', 'middle');
    countShadow.setAttribute('dominant-baseline', 'middle');
    countShadow.setAttribute('font-size', countFontSize);
    countShadow.setAttribute('font-family', 'Arial Black, sans-serif');
    countShadow.setAttribute('font-weight', '700');
    countShadow.setAttribute('fill', '#000000');
    countShadow.setAttribute('stroke', '#000000');
    countShadow.setAttribute('stroke-width', '2');
    countShadow.setAttribute('paint-order', 'stroke fill');
    countShadow.textContent = countText;
    labelGroup.appendChild(countShadow);

    // Sayı ana yazı
    const countMain = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    countMain.setAttribute('x', centerX);
    countMain.setAttribute('y', countY);
    countMain.setAttribute('text-anchor', 'middle');
    countMain.setAttribute('dominant-baseline', 'middle');
    countMain.setAttribute('font-size', countFontSize);
    countMain.setAttribute('font-family', 'Arial Black, sans-serif');
    countMain.setAttribute('font-weight', '700');
    countMain.setAttribute('fill', '#ffdd57');
    countMain.textContent = countText;
    labelGroup.appendChild(countMain);

    // En üste ekle
    svg.appendChild(labelGroup);
}

// Yardımcı Fonksiyon: DEFS yoksa oluşturur
function createDefs(svg) {
    let defs = document.getElementById('svg-defs');
    if (!defs) {
        defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
        defs.setAttribute('id', 'svg-defs');
        svg.insertBefore(defs, svg.firstChild);
    }
    return defs;
}

// ─────────────────────────────────────────────────
// REVEAL PROVINCE
// ─────────────────────────────────────────────────

// -------------------------------------------------

// 📸 TÜM HARİTAYI GÖRSEL OLARAK YENİLE (MOD DEĞİŞİMİNDE)
function refreshAllProvincesVisuals() {
    console.log('🔄 Görüntü modu değiştirildi. Yenileniyor...');
    Object.keys(claimedProvinces).forEach(provinceName => {
        // İlgili ilin görselini tekrar ata (assignProvinceToUser benzeri görsel işlem)
        const data = claimedProvinces[provinceName];
        if (!data) return;

        const safeId = getSafeId(provinceName);
        const provinceEl = document.getElementById(`province-${safeId}`);

        if (provinceEl) {
            // Renk her durumda gerekli
            provinceEl.style.stroke = data.color;

            if (PHOTO_MODE) {
                // Fotoğraflı Mod
                provinceEl.style.fill = 'transparent';
                revealProvinceWithUserImage(provinceName, safeId, data.avatar, data.displayName);
            } else {
                // Renk Modu
                provinceEl.style.fill = data.color;
                // Varsa resmi temizle
                const wrapper = document.getElementById(`wrapper-${safeId}`);
                if (wrapper) wrapper.remove();
                const clipPath = document.getElementById(`clip-${safeId}`);
                if (clipPath) clipPath.remove();
            }
        }
    });
    updateAllBorders();
}

function revealProvinceWithUserImage(provinceName, safeId, imageUrl, displayName) {
    if (!PHOTO_MODE) return; // Güvenlik önlemi
    const svg = document.getElementById('turkey-map');
    const provincePath = document.getElementById(`province-${safeId}`);

    if (!provincePath) return;

    // --- 1. ClipPath Oluştur ---
    const pathData = provincePath.getAttribute('d');
    let defs = document.getElementById('svg-defs');
    if (!defs) {
        defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
        defs.setAttribute('id', 'svg-defs');
        svg.insertBefore(defs, svg.firstChild);
    }

    const clipId = `clip-${safeId}`;
    // Varsa eskisini sil, yenisini oluştur
    const existingClip = document.getElementById(clipId);
    if (existingClip) existingClip.remove();

    const clipPath = document.createElementNS('http://www.w3.org/2000/svg', 'clipPath');
    clipPath.setAttribute('id', clipId);

    const clipPathPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    clipPathPath.setAttribute('d', pathData);
    clipPath.appendChild(clipPathPath);
    defs.appendChild(clipPath);

    // --- 2. Resim Grubunu Ayarla ---
    let imagesGroup = document.getElementById('background-image-group');
    if (!imagesGroup) {
        imagesGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        imagesGroup.setAttribute('id', 'background-image-group');

        // Referans dosyandaki mantık: En üste (veya illerden sonraya) ekle
        // MODİFİYE: Stroke'ların (Sınırların) resim üzerinde kalması için resim grubunu ALTA ekliyoruz.
        // ProvincesGroup en altta (ilk çizilen) değil, onun strokesi üstte kalsın istiyoruz.
        // SVG çizim sırası: İlk eklenen en altta.
        // ProvincesGroup (pathler) -> Stroke orada tanımlı.
        // Eğer ImageGroup'u ProvincesGroup'tan ÖNCE eklersek, Image altta kalır. Path (stroke) üstte kalır.
        const provincesGroup = document.getElementById('provinces-group');
        if (provincesGroup) {
            svg.insertBefore(imagesGroup, provincesGroup);
        } else {
            svg.appendChild(imagesGroup);
        }
    }

    // --- 3. Eski Resmi Sil ---
    const existingWrapper = document.getElementById(`wrapper-${safeId}`);
    if (existingWrapper) existingWrapper.remove();

    // FOTOĞRAF AYARLARI
    // FOTOĞRAF AYARLARI
    // Küçültüldü, sağa çekildi, 4:3 genişletildi
    const imgWidth = 900;   // Daha geniş (4:3 için)
    const imgHeight = 450;  // Küçültüldü
    const centerX = 600;    // Sağa çekildi
    const centerY = 260;

    const image = document.createElementNS('http://www.w3.org/2000/svg', 'image');
    image.setAttribute('id', `img-${safeId}`);
    image.setAttribute('x', centerX - imgWidth / 2);
    image.setAttribute('y', centerY - imgHeight / 2);
    image.setAttribute('width', imgWidth);
    image.setAttribute('height', imgHeight);

    // Referans dosyandaki YÖNTEM: Direkt URL veriyoruz
    image.setAttribute('href', imageUrl);

    // Görüntü ayarları (Referans dosyandakine benzer ama daha iyileştirilmiş 'slice' modu ile)
    image.setAttribute('preserveAspectRatio', 'none');  // 'none' = oranı bozarak uzat
    image.setAttribute('clip-path', `url(#${clipId})`);

    // Kalite komutları (Referans dosyadaki gibi)
    image.style.imageRendering = 'high-quality';
    image.setAttribute('image-rendering', 'optimizeQuality');

    const wrapper = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    wrapper.setAttribute('id', `wrapper-${safeId}`);
    wrapper.appendChild(image);

    // ✅ SADE & HIZLI ANİMASYON - Fade In
    wrapper.style.opacity = '0';
    wrapper.style.transition = 'opacity 0.2s ease-in';

    imagesGroup.appendChild(wrapper);

    requestAnimationFrame(() => {
        wrapper.style.opacity = '1';
    });
}

// ─────────────────────────────────────────────────
// USER FETCH
// ─────────────────────────────────────────────────

async function fetchUser() {
    const username = document.getElementById('username-input').value.trim().replace('@', '');
    if (!username) {
        showToast('Lütfen kullanıcı adı girin!');
        return;
    }

    // Yükleniyor efekti (Varsa)
    const preview = document.getElementById('user-preview');
    if (preview) preview.classList.remove('visible');

    try {
        // Referans dosyadaki gibi backend'e soruyoruz
        const response = await fetch(`${API_URL}/api/tiktok/user/${username}`);

        if (response.ok) {
            const data = await response.json();

            // Backend'den gelen veriyi alıyoruz
            // Referans dosyanda burada 100x100 kontrolü yok ama biz eklersek daha iyi olur
            let rawAvatar = data.avatar || data.profilePicture;
            if (rawAvatar && rawAvatar.includes('100x100')) {
                rawAvatar = rawAvatar.replace('100x100', '720x720');
            }

            currentUser = {
                username: data.username,
                displayName: data.displayName || data.nickname || username,
                avatar: rawAvatar
            };
        } else {
            throw new Error('API error');
        }
    } catch (error) {
        // Hata olursa boş avatar
        currentUser = {
            username: username,
            displayName: username,
            avatar: null
        };
    }

    // Önizlemeyi güncelle
    if (preview) {
        document.getElementById('preview-avatar').src = currentUser.avatar;
        document.getElementById('preview-name').textContent = currentUser.displayName;
        document.getElementById('preview-username').textContent = `@${currentUser.username}`;
        preview.classList.add('visible');
    }

    showToast(`✓ ${currentUser.displayName} seçildi`);
}

// ✅ Avatar Fetcher (Cache Bypass Destekli)
async function fetchHighQualityAvatar(username, bypassCache = false) {
    if (!PHOTO_MODE && !bypassCache) {
        const cached = avatarCache[username];
        return cached ? cached.highRes : null;
    }

    if (!bypassCache && avatarCache[username]) return avatarCache[username].highRes;
    try {
        const url = `${API_URL}/api/tiktok/user/${username}${bypassCache ? '?refresh=' + Date.now() : ''}`;
        const res = await fetch(url);
        if (res.ok) {
            const data = await res.json();
            let hq = data.highRes || data.avatar || data.profilePicture;
            let lq = data.lowRes || hq;

            if (hq && hq.includes('100x100')) hq = hq.replace('100x100', '720x720');

            if (hq) {
                avatarCache[username] = { highRes: hq, lowRes: lq };
                return hq;
            }
        }
    } catch (e) { console.error('Avatar fetch error:', e); }
    return null;
}

async function connectTikTok() {
    const username = document.getElementById('tiktok-live-input').value.trim().replace('@', '');
    if (!username) {
        showToast('Kullanıcı adı girin!');
        return;
    }

    suAnkiKullaniciAdi = username;

    // 🏆 Merkezi sıralama için yayıncı bilgisini kaydet
    leaderboardBuffer.streamerUsername = username;

    // Avatarı çek (BYPASS CACHE ile zorla yenile)
    fetchHighQualityAvatar(username, true).then(u => {
        if (u) {
            leaderboardBuffer.streamerAvatar = u;
            localStorage.setItem('leaderboardBuffer', JSON.stringify(leaderboardBuffer));
        }
    });

    // Bağlantı durumu göstergesi (connection-dot)
    const dot = document.getElementById('connection-dot');
    if (dot) {
        dot.classList.remove('connected');
        dot.classList.add('connecting');
    }

    // Socket bağlıysa direkt emit, değilse bağlan
    if (socket && socket.connected) {
        socket.emit('tiktokBaglan', username);
        showToast(`✓ ${username} - Yayına bağlanılıyor...`);
    } else {
        sunucuyaBaglan();
        showToast(`✓ ${username} - Sunucuya bağlanılıyor...`);
    }
}



// ─────────────────────────────────────────────────
// TOAST
// ─────────────────────────────────────────────────

function showToast(message) {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 2000);
}

// ─────────────────────────────────────────────────
// SOCKET.IO - NINETIKTOK SUNUCULARI
// ─────────────────────────────────────────────────

const SUNUCULAR = [
    "http://localhost:3000"
];

let mevcutSunucuIndex = Math.floor(Math.random() * SUNUCULAR.length);
let socket = null;
let suAnkiKullaniciAdi = "";
let gecisYapiliyor = false;

function sunucuyaBaglan() {
    if (socket) {
        socket.removeAllListeners();
        socket.disconnect();
    }

    const hedefSunucu = SUNUCULAR[mevcutSunucuIndex];
    console.log("Bağlanılan Veri Merkezi:", hedefSunucu);
    gecisYapiliyor = false;

    // Eski statusEl kaldırıldı - artık connection-dot kullanılıyor

    socket = io(hedefSunucu, {
        path: "/socket.io/",
        transports: ["websocket", "polling"],
        reconnectionAttempts: 3,
        timeout: 8000
    });

    socket.on("connect", () => {
        console.log('✅ Socket bağlantısı kuruldu:', hedefSunucu);

        if (suAnkiKullaniciAdi) {
            socket.emit('tiktokBaglan', suAnkiKullaniciAdi);
        }

        // ⚙️ AYARLARI SENKRONİZE ET
        if (typeof GAME_CONFIG !== 'undefined' && GAME_CONFIG.yarismaSuresi) {
            socket.emit('yarisma-sure-guncelle', GAME_CONFIG.yarismaSuresi);
        }

        // 💓 PING BAŞLAT
        startPing();
    });

    socket.on("durum", (data) => {
        const dot = document.getElementById('connection-dot');

        let guncelMesaj = data.mesaj || '';
        let lowerMsg = guncelMesaj.toLowerCase();

        // 1. DURUM: YAYINCI OFFLINE
        if (lowerMsg.includes("isn't online") || lowerMsg.includes("yayında değil") || lowerMsg.includes("not online")) {
            if (dot) {
                dot.classList.remove('connecting', 'connected');
            }
            showToast('⚠️ Yayıncı şu an yayında değil');
            if (socket) socket.disconnect();
            console.warn("🛑 Yayıncı offline olduğu için otomatik deneme durduruldu.");
            return;
        }

        // 2. DURUM: YAYIN AKTİF
        if (lowerMsg.includes("başarili") || lowerMsg.includes("girildi")) {
            if (dot) {
                dot.classList.remove('connecting');
                dot.classList.add('connected');
            }
            showToast('✅ Yayın bağlantısı kuruldu!');
        }


        // 3. DURUM: TEKNİK HATALAR
        if (lowerMsg.includes("yoğun") || lowerMsg.includes("limit") || lowerMsg.includes("error") ||
            lowerMsg.includes("500") || lowerMsg.includes("504") || lowerMsg.includes("408")) {
            if (statusEl) {
                statusEl.textContent = "Yayın kanalı güncelleniyor...";
            }
            sonrakiSunucuyaGec();
        }
    });

    socket.on("tiktokGift", (data) => {
        handleGift(data);
    });

    socket.on("tiktokLike", (data) => {
        handleLike(data);
    });

    socket.on("tiktokFollow", (data) => {
        handleFollow(data);
    });

    socket.on("tiktokChat", (data) => {
        const uniqueId = data.uniqueId || data.user?.uniqueId || data.userId;
        const nickname = data.nickname || data.user?.nickname || data.displayName;
        const hq = data.profilePictureUrl || data.avatar || '';
        const lq = data.avatarLowRes || hq;

        if (uniqueId && lq) {
            // Sadece avatar yenileme amaçlı
            refreshLeaderboardAvatar(uniqueId, lq);
        }
    });

    socket.on("connect_error", () => {
        console.error("❌ Sunucuya erişilemiyor, diğerine geçiliyor...");
        const dot = document.getElementById('connection-dot');
        if (dot) dot.classList.remove('connected', 'connecting');
        sonrakiSunucuyaGec();
    });

    socket.on("disconnect", (reason) => {
        stopPing();
        const dot = document.getElementById('connection-dot');
        if (dot) {
            dot.classList.remove('connected');
            dot.classList.add('connecting');
        }
        if (reason === "io server disconnect") sonrakiSunucuyaGec();
    });

    socket.on('pong', () => {
        // console.log("💓 Pong received");
        lastPongReceived = Date.now();
    });

    // 🏆 YARIŞMA SOKET DİNLEYİCİLERİ
    socket.on('yarisma-durum', (data) => {
        yarismaAktif = data.aktif;
        updateYarismaOverlay(data);

        const pauseBtn = document.getElementById('yarisma-pause-btn');
        if (pauseBtn) {
            pauseBtn.innerText = data.duraklatildi ? 'DEVAM ET' : 'DURDUR';
        }
    });

    socket.on('yarisma-bitti', async (data) => {
        yarismaAktif = false;
        hideYarismaOverlay();

        // ⏳ KUYRUKTAKİ İŞLEMLERİ YAP (Önce topraklar dağılsın)
        await processActionQueue();

        if (data.winner) {
            // ✅ HAVUZDAKİ TOPLAM HÜKÜMDARLIĞI VER (data.totalReward)
            showNotification(`🏆 ${data.winner.username} yarışmayı kazandı! Toplam ${data.totalReward} hükümdarlık fethetti!`, 'success');
            fethetVeGeriSayimBaslat(data.winner.username, data.winner.avatar, data.totalReward);

            // 🏆 WINNER SCREEN GÖSTER
            showWinnerModal(data.winner.username, data.winner.avatar, data.totalReward);
        } else if (data.iptal || data.iptAL) {
            showNotification('Yarışma sona erdi.', 'info');
        }

        // 🤴 KUYRUKTAKİ HÜKÜMDARLARI BAŞLAT (Sırayla)
        // Winner screen kapandıktan sonra (veya hemen) kuyruk başlatılabilir
        // Ancak winner screen 5sn kalıyor, bu yüzden kuyruk biraz beklese iyi olur.
        if (hakimiyetKuyrukta.length > 0) {
            const kral = hakimiyetKuyrukta.shift();
            console.log(`🚀 Yarışma bitti, sıradaki hakimiyet başlatılıyor: ${kral.name}`);
            setTimeout(() => baslatGeriSayim(kral), 6000); // 6 saniye sonra başlasın (Winner screen min 5s)
        }
    });
}


// ─────────────────────────────────────────────────
// PING / PONG (KEEP-ALIVE)
// ─────────────────────────────────────────────────
let pingInterval = null;
let lastPongReceived = Date.now();

function startPing() {
    stopPing(); // Varsa eskisi temizle
    lastPongReceived = Date.now();

    pingInterval = setInterval(() => {
        if (socket && socket.connected) {
            socket.emit('ping');

            // Eğer 35 saniyedir pong gelmediyse (Ping her 30sn atılıyor)
            if (Date.now() - lastPongReceived > 35000) {
                console.warn("⚠️ Ping timeout! Reconnecting...");
                socket.disconnect();
                socket.connect();
            }
        }
    }, 30000); // 30 saniyede bir ping
}

function stopPing() {
    if (pingInterval) clearInterval(pingInterval);
    pingInterval = null;
}

function sonrakiSunucuyaGec() {
    if (gecisYapiliyor) return;
    gecisYapiliyor = true;

    mevcutSunucuIndex = (mevcutSunucuIndex + 1) % SUNUCULAR.length;
    console.warn("🔄 Otomatik Sunucu Değişimi: Sunucu " + (mevcutSunucuIndex + 1));

    showToast('🔄 Diğer sunucu deneniyor...');

    setTimeout(sunucuyaBaglan, 3000);
}


// WebSocket yerine kullanılacak fonksiyon
function connectWebSocket() {
    sunucuyaBaglan();
}

// ⏳ KUYRUK İŞLEME MEKANİZMASI
async function processActionQueue() {
    if (actionQueue.length === 0) return;

    console.log(`🔄 Kuyruktaki ${actionQueue.length} işlem uygulanıyor...`);

    // Kuyruğun kopyasını al ve temizle (Döngü anında yenileri eklenirse karışmasın)
    const queue = [...actionQueue];
    actionQueue = [];

    for (const item of queue) {
        try {
            if (item.type === 'gift') {
                await handleGift(item.data);
            } else if (item.type === 'like') {
                await handleLike(item.data);
            } else if (item.type === 'follow') {
                await handleFollow(item.data);
            }
        } catch (e) {
            console.error('Kuyruk işlem hatası:', e);
        }
        // İşlemler arası çok kısa bir gecikme (UI kilitlenmemesi için)
        await new Promise(r => setTimeout(r, 20));
    }
    console.log("✅ Kuyruk işlemleri tamamlandı.");
}

// Duplicate kontrolü için Set
// Duplicate kontrolü KALDIRILDI (User Request)
// const processedGiftIds = new Set();

// ✅ HEDİYE VERİSİNİ İŞLE - JETON BAZLI SİSTEM
async function handleGift(data) {
    // 🔍 DEBUG: Detaylı Log
    // console.log('📦 Ham Veri:', JSON.stringify(data));

    // 1. DUPLICATE KONTROLÜ - İPTAL EDİLDİ
    // if (data.msgId) { ... }

    const uniqueId = data.uniqueId || data.user?.uniqueId || data.userId;
    const nickname = data.nickname || data.user?.nickname || data.displayName || uniqueId;
    const giftName = data.giftName || data.gift_name || data.name;
    const repeatCount = parseInt(data.repeatCount || data.repeat_count || data.count || 1) || 1;

    // ✅ NINETIKTOK FORMATI: data.amount = TOPLAM Jeton
    // Eğer data.amount sıfırsa veya yoksa (Eski sistem), repeatCount kullan
    const rawAmount = parseInt(data.amount);
    const toplamJeton = (rawAmount && rawAmount > 0) ? rawAmount : repeatCount;

    // 🏆 MERKEZİ SIRALAMA: Jetonları buffer'a ekle
    addToLeaderboardBuffer(toplamJeton);

    console.log(`✅ İŞLENİYOR: ${nickname} | ${giftName} x${repeatCount} | Jeton: ${toplamJeton} | ID: ${data.msgId}`);


    // ✅ AVATAR KONTROLÜ - Direkt TikTok Live Connector'dan gelen URL
    const avatarUrl = data.profilePictureUrl || data.avatar || '';

    // Cache'le
    if (uniqueId && avatarUrl) {
        avatarCache[uniqueId] = { highRes: avatarUrl, lowRes: avatarUrl };
        // ✅ Lider tablosu avatarını güncelle
        refreshLeaderboardAvatar(uniqueId, avatarUrl);
    }

    const avatar = avatarUrl || null;

    // Hediye türü kontrolü
    // 💎 diamondCount: birim başı elmas değeri (aynı isimli hediyeleri ayırt etmek için)
    const giftDiamondCount = parseInt(data.diamondCount) || null;
    const shieldVal = getSettingsValue(SHIELD_GIFTS, giftName);
    const attackVal = getSettingsValue(ATTACK_GIFTS, giftName);
    const scoreVal = getSettingsValue(SCORE_GIFTS, giftName, giftDiamondCount);

    // 🏆 HÜKÜMDARLIK YARIŞMASI HEDİYESİ (Her zaman işlenir)
    if (scoreVal) {
        let puan = scoreVal * repeatCount;
        console.log(`✅ Manuel Güç Uygulandı: ${giftName} (💎${giftDiamondCount}) -> ${puan} (Birim: ${scoreVal})`);
        showNotification(`⚔️ ${nickname} ${puan} hükümdarlık ile yarışmaya katılıyor!`, 'gift');
        emitYarismaAtis(uniqueId, avatarUrl, puan);
        return;
    }

    // ⚔️ YARIŞMA AKTİFKEN: Özel hediye OLMAYAN hediyeleri kuyruğa al (toprak olarak verilecek)
    if (yarismaAktif) {
        console.log(`⏳ Yarışma aktif, hediye kuyruğa alındı: ${giftName} (${toplamJeton} jeton)`);
        actionQueue.push({ type: 'gift', data: data });
        return;
    }

    if (shieldVal) {
        // KALKAN HEDİYESİ - Çarpan × hediye adedi (jeton değil!)
        let kalkanGucu = shieldVal * repeatCount;
        console.log(`🛡️ Kalkan hediyesi: ${shieldVal} çarpan × ${repeatCount} adet = ${kalkanGucu} kalkan`);
        await kalkanEkle(uniqueId, nickname, avatar, kalkanGucu);
        return;
    }
    else if (attackVal) {
        // SALDIRI HEDİYESİ - Çarpan × hediye adedi = toprak gücü, jeton = kalkan hasarı
        let mapPower = attackVal * repeatCount;
        let shieldDamage = mapPower; // ✅ DÜZELTİLDİ: Artık kalkanı jeton kadar değil, manuel belirlenen güç kadar kıracak
        console.log(`⚔️ Saldırı hediyesi: ${attackVal} çarpan × ${repeatCount} adet = ${mapPower} toprak, ${shieldDamage} kalkan hasarı`);
        await oyunMotoru(uniqueId, nickname, mapPower, shieldDamage, avatar);
        return;
    } else {
        // NORMAL HEDİYE - Jeton = Toprak gücü ve kalkan hasarı
        console.log(`🎁 Normal hediye: ${toplamJeton} jeton = ${toplamJeton} toprak & kalkan hasarı`);
        await oyunMotoru(uniqueId, nickname, toplamJeton, toplamJeton, avatar);
        showNotification(`🎁 ${nickname} - ${giftName} → ${toplamJeton} toprak`, 'gift');
    }
}

async function handleLike(data) {
    if (yarismaAktif) {
        actionQueue.push({ type: 'like', data: data });
        return;
    }

    // 🛡️ GÜVENLİK GÜNCELLEMESİ: totalLikeCount kaldırıldı (kümülatif veri ani güç patlaması yapıyordu)
    // Sadece anlık gelen beğeniyi (likeCount) esas alıyoruz.
    let likeCount = data.likeCount || data.likes || data.count || 0;

    // Eğer likeCount 0 veya hatalı geldiyse (bazen soket boş atabilir), varsayılan 1 olsun ama aşırıya kaçmasın
    if (!likeCount || likeCount < 0) likeCount = 1;

    // 🛡️ GÜVENLİK: Tek seferde 5000'den fazla beğeni gelirse (bug veya saldırı), bunu 5000 ile sınırla
    if (likeCount > 5000) {
        console.warn(`⚠️ AŞIRI BEĞENİ TESPİTİ: ${likeCount} adet. 5000 olarak sınırlandı.`);
        likeCount = 5000;
    }

    // Konsola detaylı log (takip için)
    // console.log(`👍 Beğeni İşleniyor: ${data.nickname || 'Anonim'} +${likeCount} (Raw: ${data.likeCount}, Total: ${data.totalLikeCount})`);

    globalLikeCount += likeCount;
    const HEDEF = LIKE_CONFIG.targetLikes;

    // Hedefe ulaşıldı mı?
    if (globalLikeCount >= HEDEF) {
        // Kaç kere doldu? (Örn: 1500 beğeni geldi, hedef 500 ise => 3 kere tetikle)
        const tetiklenmeSayisi = Math.floor(globalLikeCount / HEDEF);

        // Artanı devret
        globalLikeCount = globalLikeCount % HEDEF;

        // Toplam güç (Tetiklenme sayısı * Çarpan)
        const toplamGuc = tetiklenmeSayisi * LIKE_CONFIG.power;

        const nickname = data.nickname || data.user?.nickname || data.uniqueId || 'Anonim';
        const uniqueId = data.uniqueId || data.user?.uniqueId || data.userId || nickname;

        // ✅ AVATAR KONTROLÜ (Like)
        let hq = data.profilePictureUrl || data.avatar || '';
        let lq = data.avatarLowRes || hq;

        if (PHOTO_MODE && hq && hq.includes('100x100')) {
            hq = hq.replace('100x100', '720x720');
        }

        if (uniqueId && hq) {
            avatarCache[uniqueId] = { highRes: hq, lowRes: lq };
            // ✅ Lider tablosu avatarını güncelle (Base64)
            refreshLeaderboardAvatar(uniqueId, lq);
        }

        const avatar = hq || null;

        if (tetiklenmeSayisi > 0) {
            showNotification(`👍 ${HEDEF * tetiklenmeSayisi} BEĞENİ! ${nickname} SALDIRIYOR!`, 'normal');
            await oyunMotoru(uniqueId, nickname, toplamGuc, toplamGuc, avatar);
        }
    }
}

// ✅ TAKİP HANDLER
async function handleFollow(data) {
    if (yarismaAktif) {
        actionQueue.push({ type: 'follow', data: data });
        return;
    }

    if (!FOLLOW_CONFIG.enabled) return;

    const nickname = data.nickname || data.user?.nickname || data.uniqueId || 'Anonim';
    const uniqueId = data.uniqueId || data.user?.uniqueId || data.userId || nickname;

    // ✅ SPAM ENGELLEME - Sadece yayında 1 kere
    if (followedUsers.has(uniqueId)) {
        console.log(`🚫 ${nickname} zaten takip etmişti, işlem yapılmadı.`);
        return;
    }
    followedUsers.add(uniqueId);

    // ✅ AVATAR KONTROLÜ (Follow) - Direkt TikTok URL
    const avatarUrl = data.profilePictureUrl || data.avatar || '';

    if (uniqueId && avatarUrl) {
        avatarCache[uniqueId] = { highRes: avatarUrl, lowRes: avatarUrl };
        refreshLeaderboardAvatar(uniqueId, avatarUrl);
    }

    const power = FOLLOW_CONFIG.power;
    showNotification(`👤 ${nickname} TAKİP ETTİ! ${power} GÜÇ İLE SALDIRIYOR!`, 'normal', avatarUrl);

    await oyunMotoru(uniqueId, nickname, power, power, avatarUrl || null);
}
// ─────────────────────────────────────────────────
// INIT
// ─────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', function () {
    init();
});

window.addEventListener('click', function (event) {
    const modal = document.getElementById('giftModal');
    if (event.target === modal) {
        modal.style.display = 'none';
    }
});

// ─────────────────────────────────────────────────
// LEADERBOARD TIMERS
// ─────────────────────────────────────────────────
let leaderboardTimerInterval = null;

// ──────────────────────────────────────────
// TIMERS
// ──────────────────────────────────────────

function updateLeaderboardTimers() {
    // 1. Veri Yenileme (Global 1 dk'lık cycle)
    const now = new Date();
    const minutes = now.getMinutes();
    const seconds = now.getSeconds();

    // Bir sonraki dakikaya kadar kalan süre
    let target = new Date(now);
    target.setMinutes(minutes + 1);
    target.setSeconds(0);
    target.setMilliseconds(0);

    const diff = Math.max(0, target.getTime() - now.getTime());
    const timerSeconds = Math.floor(diff / 1000);
    const timerText = `0:${timerSeconds < 10 ? '0' : ''}${timerSeconds}`;

    // A. Bağışçılar Refresh Timer
    const refreshEl = document.getElementById('leaderboard-refresh-timer');
    if (refreshEl) refreshEl.textContent = `🔄 Yenilenme: ${timerText} kaldı`;

    // B. Yayıncılar Refresh Timer
    const yayincilarRefreshEl = document.getElementById('yayincilar-refresh-timer');
    if (yayincilarRefreshEl) yayincilarRefreshEl.textContent = `🔄 ${timerText}`;

    // Eğer sayaç bittiyse (ve sayfa açıksa) veriyi tazeleyebiliriz
    if (diff < 1000) {
        // Otomatik refresh
        if (openSidebars.includes('bagiscilar')) fetchDonorLeaderboard(currentDonorPeriod);
        if (openSidebars.includes('yayincilar')) fetchYayincilarLeaderboard(currentYayincilarPeriod);
    }


    // 2. Periyot Bitiş Süreleri (Countdown)

    // A. Bağışçılar Period Timer
    const donorTimerContainer = document.getElementById('period-timer-container');
    if (donorTimerContainer) {
        const period = donorTimerContainer.getAttribute('data-period') || 'daily';
        updatePeriodTimer(period, donorTimerContainer);
    }

    // B. Yayıncılar Period Timer
    const streamerTimerContainer = document.getElementById('yayincilar-period-timer-container');
    if (streamerTimerContainer) {
        const period = streamerTimerContainer.getAttribute('data-period') || 'daily';
        updatePeriodTimer(period, streamerTimerContainer);
    }
}

function updatePeriodTimer(period, element) {
    const now = new Date();
    let target = new Date();
    let label = '';

    if (period === 'daily') {
        target.setHours(24, 0, 0, 0);
        label = 'Günlük';
    } else if (period === 'weekly') {
        // Pazar gecesi 23:59:59
        const day = now.getDay();
        if (day === 0 && (now.getHours() < 23 || (now.getHours() == 23 && now.getMinutes() < 59))) {
            target.setHours(23, 59, 59, 999);
        } else {
            const daysToAdd = day === 0 ? 7 : (7 - day);
            target.setDate(now.getDate() + daysToAdd);
            target.setHours(23, 59, 59, 999);
        }
        label = 'Haftalık';
    } else if (period === 'monthly') {
        target = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
        label = 'Aylık';
    }

    const diff = target - now;

    if (diff <= 0) {
        element.textContent = `⏳ ${label} Sıralama Yenileniyor...`;
        return;
    }

    const d = Math.floor(diff / (1000 * 60 * 60 * 24));
    const h = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const m = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    const s = Math.floor((diff % (1000 * 60)) / 1000);

    let text = "";
    if (d > 0) text += `${d}g `;
    text += `${h}s ${m}dk ${s}sn`;

    element.textContent = `⏳ ${label} Bitişine: ${text}`;
}

// ─────────────────────────────────────────────────
// SIDEBAR & LEADERBOARD LOGIC
// ─────────────────────────────────────────────────

const openSidebars = [];

function toggleSidebar(name) {
    const sidebar = document.querySelector(`.sidebar-panel.${name}`);
    if (!sidebar) {
        console.error(`Sidebar ${name} not found`);
        return;
    }

    const index = openSidebars.indexOf(name);

    if (index > -1) {
        // CLOSE
        openSidebars.splice(index, 1);
        sidebar.style.display = 'none';
        sidebar.classList.remove('active');
    } else {
        // OPEN
        openSidebars.push(name);
        sidebar.style.display = 'flex';
        sidebar.classList.add('active');

        if (name === 'bagiscilar') fetchDonorLeaderboard('daily');
        if (name === 'yayincilar') fetchYayincilarLeaderboard('daily');
    }

    updateSidebarStacking();
}

function updateSidebarStacking() {
    // 1. Reset Stacking Classes on Sidebars
    document.querySelectorAll('.sidebar-panel').forEach(el => {
        el.classList.remove('second', 'third', 'fourth');
    });

    // 2. Apply Stacking Classes based on order
    // openSidebars[0] -> Right: 0 (No class)
    if (openSidebars.length > 1) {
        const name = openSidebars[1];
        document.querySelector(`.sidebar-panel.${name}`)?.classList.add('second');
    }
    if (openSidebars.length > 2) {
        const name = openSidebars[2];
        document.querySelector(`.sidebar-panel.${name}`)?.classList.add('third');
    }
    if (openSidebars.length > 3) {
        const name = openSidebars[3];
        document.querySelector(`.sidebar-panel.${name}`)?.classList.add('fourth');
    }

    // 3. Update Body Class for Container Resizing
    document.body.classList.remove('sidebar-count-1', 'sidebar-count-2', 'sidebar-count-3', 'sidebar-count-4');
    if (openSidebars.length > 0) {
        document.body.classList.add(`sidebar-count-${openSidebars.length}`);
    }
}

// ──────────────────────────────────────────
// DONOR LEADERBOARD (BAĞIŞÇILAR)
// ──────────────────────────────────────────

let currentDonorPeriod = 'daily';

async function fetchDonorLeaderboard(period) {
    currentDonorPeriod = period;
    const list = document.getElementById('global-leaderboard-list');
    if (!list) return;

    list.innerHTML = '<div style="text-align:center; padding:20px; color:rgba(255,255,255,0.7);">Yükleniyor...</div>';

    try {
        const res = await fetch(`${API_URL}/api/leaderboard/donors?period=${period}`);
        const json = await res.json();
        renderLeaderboardList(list, json.data, '💎');
    } catch (e) {
        console.error(e);
        list.innerHTML = '<div style="text-align:center; padding:20px; color:red;">Hata oluştu.</div>';
    }
}

function switchLeaderboardTab(period) {
    document.querySelectorAll('.tab-btn.leaderboard-tab').forEach(b => {
        b.classList.toggle('active', b.dataset.period === period);
    });

    const timerContainer = document.getElementById('period-timer-container');
    if (timerContainer) timerContainer.setAttribute('data-period', period);

    fetchDonorLeaderboard(period);
    if (timerContainer) updatePeriodTimer(period, timerContainer);
}

// ──────────────────────────────────────────
// STREAMER LEADERBOARD (YAYINCILAR)
// ──────────────────────────────────────────

let currentYayincilarPeriod = 'daily';

async function fetchYayincilarLeaderboard(period) {
    currentYayincilarPeriod = period;
    const list = document.getElementById('yayincilar-leaderboard-list');
    if (!list) return;

    list.innerHTML = '<div style="text-align:center; padding:20px; color:rgba(255,255,255,0.7);">Yükleniyor...</div>';

    try {
        // Reuse existing /api/leaderboard endpoint (which was Streamer Ranking originally)
        const res = await fetch(`${API_URL}/api/leaderboard?period=${period}`);
        const json = await res.json();
        // The API returns { data: [...] } ? Let's allow for direct array or wrapped
        const data = Array.isArray(json) ? json : (json.data || []);

        renderLeaderboardList(list, data, '🏆');
    } catch (e) {
        console.error(e);
        list.innerHTML = '<div style="text-align:center; padding:20px; color:red;">Hata oluştu.</div>';
    }
}

function switchYayincilarTab(period) {
    document.querySelectorAll('.tab-btn.yayincilar-tab').forEach(b => {
        b.classList.toggle('active', b.dataset.period === period);
    });

    // Set Period Data on Timer Container
    const timerContainer = document.getElementById('yayincilar-period-timer-container');
    if (timerContainer) timerContainer.setAttribute('data-period', period);

    fetchYayincilarLeaderboard(period);
    if (timerContainer) updatePeriodTimer(period, timerContainer);
}

// Helper Render Function (updateGlobalLeaderboardUI ile aynı stil)
function renderLeaderboardList(container, data, scoreSuffix) {
    if (!data || data.length === 0) {
        container.innerHTML = '<div style="text-align: center; color: var(--text-secondary); padding: 30px;">Henüz veri yok.</div>';
        return;
    }

    container.innerHTML = data.slice(0, 99).map((item, index) => {
        const medal = index === 0 ? '🥇' : index === 1 ? '🥈' : index === 2 ? '🥉' : `${index + 1}.`;
        const rowClass = index < 3 ? 'top-3' : '';

        // Handle varying API response structures (donors vs streamers)
        const name = item.displayName || item.username || 'Anonim';
        const user = item.username || '';
        const score = item.coins || item.totalCoins || 0;

        const avatarHtml = item.avatar
            ? `<img src="${item.avatar}" style="width: 40px; height: 40px; border-radius: 50%; object-fit: cover;" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex'">
               <div style="display: none; width: 40px; height: 40px; border-radius: 50%; background: #333; color: #fff; align-items: center; justify-content: center; font-size: 20px;">👤</div>`
            : `<div style="display: flex; width: 40px; height: 40px; border-radius: 50%; background: #333; color: #fff; align-items: center; justify-content: center; font-size: 20px;">👤</div>`;

        return `
            <div class="leaderboard-row ${rowClass}" style="display: flex; align-items: center; gap: 12px; padding: 12px; margin: 6px 0; background: rgba(255,255,255,0.05); border-radius: 10px; ${index < 3 ? 'border: 1px solid rgba(255,215,0,0.3);' : ''}">
                <span style="font-size: 1.2em; min-width: 35px;">${medal}</span>
                ${avatarHtml}
                <div style="flex: 1;">
                    <div style="font-weight: bold; color: ${index < 3 ? '#ffd700' : 'white'};">@${user}</div>
                    <div style="font-size: 0.85em; color: var(--text-secondary);">${name}</div>
                </div>
                <div style="font-weight: bold; color: #4fc3f7; font-size: 1.1em;">${scoreSuffix} ${score.toLocaleString()}</div>
            </div>
        `;
    }).join('');
}


// Start Timers
if (!leaderboardTimerInterval) {
    leaderboardTimerInterval = setInterval(updateLeaderboardTimers, 1000);
}

// ─────────────────────────────────────────────────
// 🗺️ HARİTA ZOOM & PAN FONKSİYONLARI (60fps Smooth)
// ─────────────────────────────────────────────────

function initMapZoomPan() {
    const mapContainer = document.querySelector('.map-container');
    const svg = document.getElementById('turkey-map');
    const resetBtn = document.getElementById('map-reset-btn');

    if (!mapContainer || !svg) return;

    // ViewBox değerlerini parse et
    const defaultVB = mapZoom.defaultViewBox.split(' ').map(Number);
    let currentVB = [...defaultVB]; // [x, y, width, height]
    let targetVB = [...defaultVB];  // Hedef viewBox (smooth için)
    let isAnimating = false;

    // Smooth animasyon hızı (0-1 arası, 1'e yakın = daha hızlı)
    const smoothFactor = 0.15;

    // Lerp (Linear Interpolation) fonksiyonu
    function lerp(start, end, factor) {
        return start + (end - start) * factor;
    }

    // Smooth animasyon döngüsü
    function animateZoom() {
        if (!isAnimating) return;

        // Her değeri hedef değere doğru yumuşatarak hareket ettir
        let needsUpdate = false;
        for (let i = 0; i < 4; i++) {
            if (Math.abs(currentVB[i] - targetVB[i]) > 0.01) {
                currentVB[i] = lerp(currentVB[i], targetVB[i], smoothFactor);
                needsUpdate = true;
            } else {
                currentVB[i] = targetVB[i];
            }
        }

        if (needsUpdate) {
            svg.setAttribute('viewBox', currentVB.join(' '));
            requestAnimationFrame(animateZoom);
        } else {
            isAnimating = false;
            updateResetButtonVisibility();
        }
    }

    // Smooth zoom'u başlat
    function startSmoothZoom() {
        if (!isAnimating) {
            isAnimating = true;
            requestAnimationFrame(animateZoom);
        }
    }

    // Mouse Wheel Zoom (Smooth)
    mapContainer.addEventListener('wheel', (e) => {
        e.preventDefault();

        const rect = svg.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;

        // Mouse pozisyonunu viewBox koordinatlarına çevir (current değil target'a göre)
        const svgX = targetVB[0] + (mouseX / rect.width) * targetVB[2];
        const svgY = targetVB[1] + (mouseY / rect.height) * targetVB[3];

        // Zoom faktörü (daha küçük değerler = daha yumuşak)
        const zoomFactor = e.deltaY > 0 ? 1.08 : 0.92;

        // Yeni boyutlar
        let newWidth = targetVB[2] * zoomFactor;
        let newHeight = targetVB[3] * zoomFactor;

        // Limit kontrolü
        const minWidth = defaultVB[2] * 0.25; // Max zoom in (4x)
        const maxWidth = defaultVB[2] * 2;    // Max zoom out (0.5x)

        if (newWidth < minWidth) {
            newWidth = minWidth;
            newHeight = defaultVB[3] * (newWidth / defaultVB[2]);
        }
        if (newWidth > maxWidth) {
            newWidth = maxWidth;
            newHeight = defaultVB[3] * (newWidth / defaultVB[2]);
        }

        // Mouse noktasına doğru zoom yap
        const scale = newWidth / targetVB[2];
        const newX = svgX - (svgX - targetVB[0]) * scale;
        const newY = svgY - (svgY - targetVB[1]) * scale;

        // Hedef viewBox'ı güncelle
        targetVB = [newX, newY, newWidth, newHeight];

        // Smooth animasyonu başlat
        startSmoothZoom();
        updateResetButtonVisibility();
    }, { passive: false });

    // Sağ Tık ile Pan (Sürükle) - Bu direkt olsun, smooth gereksiz
    mapContainer.addEventListener('mousedown', (e) => {
        if (e.button === 2) { // Sağ tık
            e.preventDefault();
            mapZoom.isPanning = true;
            mapZoom.startX = e.clientX;
            mapZoom.startY = e.clientY;
            mapZoom.lastTranslateX = targetVB[0];
            mapZoom.lastTranslateY = targetVB[1];
            mapContainer.classList.add('panning');

            // Pan sırasında animasyonu durdur
            isAnimating = false;
        }
    });

    document.addEventListener('mousemove', (e) => {
        if (!mapZoom.isPanning) return;

        const rect = svg.getBoundingClientRect();
        const dx = (e.clientX - mapZoom.startX) * (currentVB[2] / rect.width);
        const dy = (e.clientY - mapZoom.startY) * (currentVB[3] / rect.height);

        currentVB[0] = mapZoom.lastTranslateX - dx;
        currentVB[1] = mapZoom.lastTranslateY - dy;
        targetVB[0] = currentVB[0];
        targetVB[1] = currentVB[1];

        svg.setAttribute('viewBox', currentVB.join(' '));
    });

    document.addEventListener('mouseup', (e) => {
        if (mapZoom.isPanning) {
            mapZoom.isPanning = false;
            mapContainer.classList.remove('panning');
            updateResetButtonVisibility();
        }
    });

    // Sağ tık menüsünü engelle
    mapContainer.addEventListener('contextmenu', (e) => {
        e.preventDefault();
    });

    // Yenile butonu görünürlüğünü kontrol et
    function updateResetButtonVisibility() {
        const isDefault =
            Math.abs(targetVB[0] - defaultVB[0]) < 1 &&
            Math.abs(targetVB[1] - defaultVB[1]) < 1 &&
            Math.abs(targetVB[2] - defaultVB[2]) < 1 &&
            Math.abs(targetVB[3] - defaultVB[3]) < 1;

        if (isDefault) {
            resetBtn.classList.remove('visible');
            mapContainer.classList.remove('zoomed');
        } else {
            resetBtn.classList.add('visible');
            mapContainer.classList.add('zoomed');
        }
    }

    // Global reset fonksiyonu (smooth animasyonlu)
    window.resetMapView = function () {
        targetVB = [...defaultVB];
        startSmoothZoom();
        console.log('🗺️ Harita görünümü sıfırlanıyor...');
    };

    console.log('🗺️ Harita Zoom/Pan sistemi aktif (60fps Smooth)');
}

// Sayfa yüklendiğinde zoom/pan'ı başlat
document.addEventListener('DOMContentLoaded', () => {
    setTimeout(initMapZoomPan, 500); // Harita yüklendikten sonra
});

// ─────────────────────────────────────────────────
// 🎁 HEDİYE SEÇİM MODALI (Görsel Seçici)
// ─────────────────────────────────────────────────

let availableGiftsCache = [];
let currentGiftInput = null;
let currentGiftButtonId = null; // Store the ID of the button to update image

async function fetchAvailableGifts() {
    if (availableGiftsCache.length > 0) return availableGiftsCache;

    try {
        const loadingDiv = document.querySelector('#gift-grid div');
        if (loadingDiv) loadingDiv.textContent = 'Hediyeler TikTok\'tan çekiliyor...';

        // Try getting from localStorage first
        const cached = localStorage.getItem('tiktok_gifts_v2');
        if (cached) {
            const parsed = JSON.parse(cached);
            // Cache valid for 24 hours
            if (parsed.timestamp && Date.now() - parsed.timestamp < 86400000) {
                availableGiftsCache = parsed.data;
                return parsed.data;
            }
        }

        const response = await fetch(`/tiktok/gifts?t=${Date.now()}`); // Cache busting
        const gifts = await response.json();

        if (Array.isArray(gifts) && gifts.length > 0) {
            availableGiftsCache = gifts;
            localStorage.setItem('tiktok_gifts_v2', JSON.stringify({
                timestamp: Date.now(),
                data: gifts
            }));
            return gifts;
        } else {
            // Fallback
            return TIKTOK_GIFTS_LIST.map(name => ({
                giftName: name,
                image: 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/gift_gray_placeholder~tplv-obj.png',
                diamondCount: 0
            }));
        }
    } catch (error) {
        console.error('Hediye listesi alınamadı:', error);
        return [];
    }
}

window.openGiftSelector = async function (inputElement, buttonId = null) {
    currentGiftInput = inputElement;
    currentGiftButtonId = buttonId;

    const modal = document.getElementById('gift-selection-modal');
    if (!modal) return;

    modal.style.display = 'flex';

    const grid = document.getElementById('gift-grid');

    // Show cache immediately if present
    if (availableGiftsCache.length > 0) {
        renderGiftGrid(availableGiftsCache);
    } else {
        grid.innerHTML = '<div style="text-align:center; padding:20px; color:#aaa;">Yükleniyor...</div>';
        await fetchAvailableGifts();
        renderGiftGrid(availableGiftsCache);
    }

    const searchInput = document.getElementById('gift-search-input');
    if (searchInput) {
        searchInput.value = '';
        searchInput.focus();
    }
};

window.closeGiftModal = function () {
    const modal = document.getElementById('gift-selection-modal');
    if (modal) modal.style.display = 'none';
    currentGiftInput = null;
    currentGiftButtonId = null;
};

window.renderGiftGrid = function (gifts) {
    const grid = document.getElementById('gift-grid');
    if (!grid) return;

    grid.innerHTML = '';

    if (!gifts || gifts.length === 0) {
        grid.innerHTML = '<div style="text-align:center; padding:20px; color:#aaa; grid-column: 1/-1;">Hediye bulunamadı.</div>';
        return;
    }

    // Limit to top 200 for performance
    const itemsToShow = gifts.slice(0, 200);
    const fragment = document.createDocumentFragment();

    itemsToShow.forEach(gift => {
        const name = gift.giftName;
        const price = gift.diamondCount;
        // Use lower res image if available, hacky way but effective for tiktok defaults
        const imgUrl = gift.image.replace('~tplv-obj.png', '~tplv-obj.webp') || '';

        const item = document.createElement('div');
        item.className = 'gift-item';
        // Pass imgUrl to selectGift
        item.onclick = () => selectGift(name, gift.image, gift.diamondCount || 0);

        item.innerHTML = `
            <img src="${imgUrl}" alt="${name}" loading="lazy" style="content-visibility: auto" onerror="this.src='https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/gift_gray_placeholder~tplv-obj.png'">
            <span title="${name}">${name}</span>
            <div class="coin-price">
                <span>💎</span>${price}
            </div>
        `;
        fragment.appendChild(item);
    });

    grid.appendChild(fragment);
};

let searchDebounceTimer = null;
window.filterGifts = function (query) {
    clearTimeout(searchDebounceTimer);

    searchDebounceTimer = setTimeout(() => {
        if (!query) {
            renderGiftGrid(availableGiftsCache);
            return;
        }

        const lowerQ = query.toLowerCase();
        // Improve search including turkish chars
        const filtered = availableGiftsCache.filter(g =>
            g.giftName.toLocaleLowerCase('tr').includes(lowerQ) ||
            g.giftName.toLowerCase().includes(lowerQ)
        );

        renderGiftGrid(filtered);
    }, 150);
};

window.selectGift = function (giftName, giftImage, giftDiamondCount = 0) {
    if (currentGiftInput) {
        currentGiftInput.value = giftName;
        // 💎 Diamond count bilgisini data attribute olarak kaydet
        currentGiftInput.setAttribute('data-diamond-count', giftDiamondCount || 0);
        currentGiftInput.dispatchEvent(new Event('input', { bubbles: true }));

        // Update button image if ID is provided
        if (currentGiftButtonId && giftImage) {
            const btn = document.getElementById(currentGiftButtonId);
            if (btn) {
                const img = btn.querySelector('img');
                if (img) img.src = giftImage;
            }
        }

        currentGiftInput.style.borderColor = '#4caf50';
        setTimeout(() => currentGiftInput.style.borderColor = 'rgba(255,255,255,0.1)', 500);
    }
    closeGiftModal();
};

// Modal dışına tıklayınca kapatma
window.onclick = function (event) {
    const modal = document.getElementById('gift-selection-modal');
    if (event.target == modal) {
        closeGiftModal();
    }
};

// ─────────────────────────────────────────────────
// 🏆 HÜKÜMDARLIK YARIŞMASI UI
// ─────────────────────────────────────────────────

function updateYarismaOverlay(data) {
    let overlay = document.getElementById('yarisma-overlay');

    if (!data.aktif) {
        if (overlay) overlay.classList.remove('active');
        return;
    }

    if (!overlay) {
        console.warn('⚠️ Yarışma overlay bulunamadı!');
        return;
    }

    overlay.classList.add('active');

    // Timer güncelle
    const timerEl = document.getElementById('yarisma-timer');
    if (timerEl) {
        timerEl.innerText = data.kalanSure;
        timerEl.className = 'yarisma-timer' + (data.kalanSure <= 10 ? ' warning' : ' safe');
    }

    // Toplam güncelle
    const toplamEl = document.getElementById('yarisma-toplam');
    if (toplamEl) toplamEl.innerText = data.toplam;

    // Yarışmacı listesi güncelle
    const listEl = document.getElementById('yarisma-list');
    if (listEl && data.yarismacalar) {
        listEl.innerHTML = data.yarismacalar.map((y, i) => {
            let avatar = y.avatar || 'https://api.dicebear.com/7.x/thumbs/svg?seed=' + y.username;
            if (avatar.includes('720x720')) avatar = avatar.replace('720x720', '100x100');

            return `
            <div class="yarisma-item ${y.isLider ? 'lider' : ''}">
                <span class="yarisma-rank">${i + 1}</span>
                <img src="${avatar}" class="yarisma-avatar">
                <span class="yarisma-name">${y.username}</span>
                <span class="yarisma-miktar">${y.miktar}</span>
                ${y.isLider ? '<span class="yarisma-lider-badge">👑</span>' : ''}
            </div>
        `;
        }).join('');
    }
}

function hideYarismaOverlay() {
    const overlay = document.getElementById('yarisma-overlay');
    if (overlay) overlay.classList.remove('active');
}

// Yarışma kazananı sadece hükümdar listesine eklenir (Harita etkilenmez)
async function fethetVeGeriSayimBaslat(username, avatar, hukumdarlik) {
    console.log('🏆 fethetVeGeriSayimBaslat çağrıldı:', { username, avatar, hukumdarlik });

    // Undefined kontrol
    if (!username) {
        console.error('❌ Username undefined!');
        return;
    }

    // ✅ HÜKÜMDAR LİSTESİNE EKLE
    hukumdarlar = JSON.parse(localStorage.getItem('hukumdarListesi')) || [];
    let mevcut = hukumdarlar.find(h => h.id === username || h.takim === username);

    if (mevcut) {
        mevcut.sayi += hukumdarlik;
        mevcut.avatar = avatar || mevcut.avatar;
    } else {
        hukumdarlar.push({
            id: username,
            takim: username, // id ile aynı
            name: username, // Eklendi
            sayi: hukumdarlik,
            avatar: avatar || `https://api.dicebear.com/7.x/thumbs/svg?seed=${username}`,
            renk: getRandomColor()
        });
    }

    localStorage.setItem('hukumdarListesi', JSON.stringify(hukumdarlar));
    renderHukumdarList(); // Listeyi güncelle
    updateLeadersTicker(); // Ticker güncelle

    console.log(`🏆 ${username} yarışmayı kazandı! ${hukumdarlik} hükümdarlık listeye eklendi. Harita değişmedi.`);
    showNotification(`👑 ${username} ${hukumdarlik} puan ile Hükümdar Listesine eklendi!`, 'success');
}

// Hükümdarlık hediyesi atıldığında yarışmaya gönder
function emitYarismaAtis(username, avatar, miktar) {
    if (socket && socket.connected) {
        socket.emit('yarisma-atis', {
            username,
            avatar,
            miktar
        });
    }
}

// Yarışma süresini güncelle (ayarlardan)
function updateYarismaSuresiConfig() {
    const input = document.getElementById('yarismaSuresiInput');
    if (input && socket && socket.connected) {
        const sureSn = parseInt(input.value) || 60;
        GAME_CONFIG.yarismaSuresi = sureSn;
        localStorage.setItem('gameConfig', JSON.stringify(GAME_CONFIG));
        socket.emit('yarisma-sure-guncelle', sureSn);
        showToast(`✅ Yarışma süresi ${sureSn} saniye olarak ayarlandı.`);
    }
}
window.updateYarismaSuresiConfig = updateYarismaSuresiConfig;

// 🏆 YARIŞMA KONTROL FONKSİYONLARI (Window Scope)
window.toggleYarismaPause = function () {
    if (socket && socket.connected) {
        socket.emit('yarisma-durdur');
    }
};

window.cancelYarisma = function () {
    if (confirm('Yarışmayı iptal etmek istediğinize emin misiniz?')) {
        if (socket && socket.connected) {
            socket.emit('yarisma-iptal');
        }
    }
};

// 🛰️ YARIŞMA SOKET DİNLEYİCİLERİ
// Not: yarismaAktif değişkeni dosya başında deklare edildi.

// 🏁 SAYFA YÜKLENDİĞİNDE AYARLARI ILKLENDIR
function initCompetitionSettings() {
    const input = document.getElementById('yarismaSuresiInput');
    if (input && typeof GAME_CONFIG !== 'undefined') {
        input.value = GAME_CONFIG.yarismaSuresi || 60;
    }

    // Like & Follow Config Init
    const likeTargetInput = document.getElementById('likeTargetInput');
    const likePowerInput = document.getElementById('likePowerInput');
    const followEnabledInput = document.getElementById('followEnabledInput');
    const followPowerInput = document.getElementById('followPowerInput');

    if (typeof LIKE_CONFIG !== 'undefined') {
        if (likeTargetInput) likeTargetInput.value = LIKE_CONFIG.targetLikes;
        if (likePowerInput) likePowerInput.value = LIKE_CONFIG.power;
    }

    if (typeof FOLLOW_CONFIG !== 'undefined') {
        if (followEnabledInput) followEnabledInput.checked = FOLLOW_CONFIG.enabled;
        if (followPowerInput) followPowerInput.value = FOLLOW_CONFIG.power;
    }
}

// Modal açıldığında da senkronize et (önlem olarak)
const originalOpenGiftModal = window.openGiftModal;
window.openGiftModal = function () {
    if (typeof originalOpenGiftModal === 'function') originalOpenGiftModal();
    initCompetitionSettings();
};

document.addEventListener('DOMContentLoaded', initCompetitionSettings);
// Yedek ilklendirme
setTimeout(initCompetitionSettings, 1000);

// ─────────────────────────────────────────────────
// 🏆 YENİ WINNER MODAL (MAP İÇİNDE INTEGRATED)
// ─────────────────────────────────────────────────
window.showWinnerModal = function (username, avatar) {
    console.log('🏆 showWinnerModal called for:', username);

    // Eski modalı da kapat (varsa)
    const oldModal = document.getElementById('winner-modal');
    if (oldModal) oldModal.style.display = 'none';

    // Yeni modalı bul ve güncelle
    const overlay = document.getElementById('winner-overlay');
    const avatarImg = document.getElementById('winner-avatar');
    const nameText = document.getElementById('winner-name');

    if (!overlay) {
        console.error('Winner overlay bulunamadı!');
        return;
    }

    // Hide other overlays just in case
    const eliminationOverlay = document.getElementById('elimination-overlay');
    if (eliminationOverlay) eliminationOverlay.classList.remove('active');

    // Set data
    if (nameText) {
        // "Kazanan" yazısı yerine direkt ismi yazalım
        // Eğer username boşsa veya undefined ise 'Bilinmeyen' yazmasın, kontrol edelim
        const displayName = username || 'Gizli Oyuncu';
        nameText.textContent = displayName;
    }

    // Amount (Eğer overlay'de varsa)
    const amountEl = document.getElementById('winner-amount');
    if (amountEl && arguments.length > 2) {
        amountEl.textContent = arguments[2];
    } else if (amountEl) {
        amountEl.textContent = "0"; // Varsayılan
    }

    if (avatarImg) {
        // High res if available in cache
        if (window.avatarCache && window.avatarCache[username]) {
            avatarImg.src = window.avatarCache[username].highRes;
        } else {
            avatarImg.src = avatar || 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/gift_gray_placeholder~tplv-obj.png';
        }

        avatarImg.onerror = function () {
            this.src = 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/gift_gray_placeholder~tplv-obj.png';
        };
    }

    // Show
    overlay.style.display = 'flex'; // Ensure flex first
    setTimeout(() => {
        overlay.classList.add('active'); // Add class for animation
    }, 10);

    // Otomatik Kapat (7 saniye sonra)
    setTimeout(() => {
        hideWinnerModal();
    }, 7000);

    // Confetti
    if (typeof confetti === 'function') {
        const duration = 5000;
        const end = Date.now() + duration;

        (function frame() {
            confetti({
                particleCount: 5,
                angle: 60,
                spread: 55,
                origin: { x: 0 },
                colors: ['#ffd700', '#ff8c00', '#ffffff']
            });
            confetti({
                particleCount: 5,
                angle: 120,
                spread: 55,
                origin: { x: 1 },
                colors: ['#ffd700', '#ff8c00', '#ffffff']
            });

            if (Date.now() < end) {
                requestAnimationFrame(frame);
            }
        }());
    }
};

// ─────────────────────────────────────────────────
// 🏁 MANUEL YARIŞMA SİSTEMİ
// ─────────────────────────────────────────────────

let manualParticipants = [];

window.addManualParticipant = function () {
    const nameInput = document.getElementById('manual-user-name');
    const countInput = document.getElementById('manual-user-count');
    const listContainer = document.getElementById('manual-participants-list');

    const name = nameInput.value.trim();
    const count = parseInt(countInput.value);

    if (!name) {
        showToast('❌ Kullanıcı adı boş olamaz!');
        return;
    }
    if (isNaN(count) || count <= 0) {
        showToast('❌ Geçersiz puan!');
        return;
    }

    // Ekle
    manualParticipants.push({ name, count });

    // Temizle
    nameInput.value = '';
    countInput.value = '100';

    updateManualParticipantsList();
};

window.removeManualParticipant = function (index) {
    manualParticipants.splice(index, 1);
    updateManualParticipantsList();
};

function updateManualParticipantsList() {
    const listContainer = document.getElementById('manual-participants-list');
    listContainer.innerHTML = '';

    if (manualParticipants.length === 0) {
        listContainer.innerHTML = '<div style="text-align: center; color: #666; font-size: 12px; padding: 10px;">Henüz katılımcı eklenmedi.</div>';
        return;
    }

    manualParticipants.forEach((p, index) => {
        const item = document.createElement('div');
        item.style.cssText = 'display: flex; justify-content: space-between; align-items: center; background: rgba(255,255,255,0.05); padding: 5px 10px; margin-bottom: 5px; border-radius: 4px;';
        item.innerHTML = `
            <div style="font-size: 13px; color: #ddd;">
                <span style="color: #10b981; font-weight: bold;">${p.count}</span> - ${p.name}
            </div>
            <button onclick="removeManualParticipant(${index})" style="background: none; border: none; color: #ff5555; cursor: pointer; font-size: 16px;">&times;</button>
        `;
        listContainer.appendChild(item);
    });
}

window.startManualCompetition = function () {
    const durationInput = document.getElementById('manual-duration');
    const duration = parseInt(durationInput.value);

    if (isNaN(duration) || duration <= 0) {
        showToast('❌ Geçersiz süre!');
        return;
    }

    if (socket && socket.connected) {
        // Hem süre hem de katılımcı listesini gönderiyoruz
        socket.emit('yarisma-baslat', {
            sure: duration,
            participants: manualParticipants
        });

        // Manuel başlatmada katılımcı varsa otomatik olarak temizleyelim mi?
        // Şimdilik kalsın, belki tekrar başlatmak ister.
        // manualParticipants = []; 
        // updateManualParticipantsList();

        showToast(`🏁 ${duration} saniyelik yarışma başlatılıyor...`);

        // Settings modalını kapat
        const settingsModal = document.getElementById('giftModal');
        if (settingsModal) settingsModal.style.display = 'none';

        // Yeni gift modalı kapat
        closeGiftModal();
    } else {
        showToast('❌ Sunucuya bağlı değil!');
    }
};

window.hideWinnerModal = function () {
    const overlay = document.getElementById('winner-overlay');
    if (overlay) {
        overlay.classList.remove('active');
        setTimeout(() => {
            overlay.style.display = 'none';
        }, 500); // Wait for fade out
    }
};

// ─────────────────────────────────────────────────
// 📸 MOD GÜNCELLEME (Frontend -> Backend)
// ─────────────────────────────────────────────────
window.toggleSizeMode = function () {
    const checkbox = document.getElementById('photoModeToggle');
    if (checkbox) {
        PHOTO_MODE = checkbox.checked;
        localStorage.setItem('photoMode', PHOTO_MODE);

        console.log(`📸 Fotoğraflı Mod: ${PHOTO_MODE ? 'AÇIK' : 'KAPALI'}`);

        // Kullanıcıya bilgi ver ve restart iste
        showToast(`📸 Mod değişti, oyun yeniden başlatılıyor...`);

        // UI Güncelle
        if (typeof updateAllBorders === 'function') {
            updateAllBorders();
        }

        // Bot'a restart sinyali gönder
        if (typeof socket !== 'undefined' && socket && socket.connected) {
            socket.emit('foto-modu-guncelle', PHOTO_MODE); // State'i güncelle

            setTimeout(() => {
                socket.emit('server-restart-request'); // Restart tetikle

                // Sayfayı da yenile (3 saniye sonra)
                setTimeout(() => {
                    location.reload();
                }, 3000);
            }, 500);
        }
    }
};

// ─────────────────────────────────────────────────
// 👤 İSİM GÖSTER/GİZLE
// ─────────────────────────────────────────────────
window.toggleShowNames = function () {
    const checkbox = document.getElementById('showNamesToggle');
    if (checkbox) {
        SHOW_NAMES = checkbox.checked;
        localStorage.setItem('showNames', SHOW_NAMES);
        console.log(`👤 İsimler: ${SHOW_NAMES ? 'AÇIK' : 'KAPALI'}`);
        if (typeof updateAllBorders === 'function') {
            updateAllBorders();
        }
    }
};

// Sayfa yüklendiğinde ve socket bağlandığında durumu bildir
if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        // Socket bağlantısını bekle ve durumu bildir
        const checkSocket = setInterval(() => {
            if (typeof socket !== 'undefined' && socket && socket.connected) {
                console.log(`📸 Socket bağlandı, Foto Modu bildiriliyor: ${PHOTO_MODE}`);
                socket.emit('foto-modu-guncelle', PHOTO_MODE);
                clearInterval(checkSocket);

                // Ayrıca disconnect/reconnect durumları için dinleyici ekle
                socket.on('connect', () => {
                    socket.emit('foto-modu-guncelle', PHOTO_MODE);
                });
            }
        }, 1000); // Her saniye kontrol et
    });
}