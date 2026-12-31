// --- Firebase 設定 ---
const firebaseConfig = {
    apiKey: "AIzaSyD_pRlal_wb4XVAr7x2K_TxDZ1Y_nRDTSw",
    authDomain: "star-saving-improved.firebaseapp.com",
    projectId: "star-saving-improved",
    storageBucket: "star-saving-improved.firebasestorage.app",
    messagingSenderId: "106708188493",
    appId: "1:106708188493:web:7fdb2968c596173dff8b04",
    measurementId: "G-6J31N44N8S"
};

firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.firestore();

// 強制本機持久登入（讓主畫面書籤與跨分頁都能維持登入狀態）
auth.setPersistence(firebase.auth.Persistence.LOCAL).catch(() => {});

const STORAGE_KEY = 'starSaving2027Data';

function getDefaultData() {
    return {
        rates: { story: 1, post: 5 },
        idols: [],
        todayCounts: {},
        history: {},
        bgImage: ''
    };
}

let appData = loadLocalData();
let currentUser = null;
let unsubscribeFirestore = null;
let isApplyingRemote = false;

let viewingYear = new Date().getFullYear();
let viewingMonth = new Date().getMonth() + 1;
let currentEditingDate = '';

function loadLocalData() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return getDefaultData();
        return Object.assign(getDefaultData(), JSON.parse(raw));
    } catch {
        return getDefaultData();
    }
}

function saveAll() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(appData));
    } catch (e) {
        console.warn('本機儲存空間已滿或受限:', e);
    }

    if (currentUser && !isApplyingRemote) {
        db.collection('users').doc(currentUser.uid).set(appData)
            .then(() => setSyncStatus('☁️ 已即時同步到雲端', true))
            .catch(err => {
                console.error('雲端同步失敗:', err);
                setSyncStatus('⚠️ 雲端同步失敗（可能圖片過大），已暫存於本機', false);
            });
    }
}

function setSyncStatus(text, isOk) {
    const el = document.getElementById('sync-status');
    if (!el) return;
    el.innerText = text;
    el.className = isOk ? 'sync-status synced' : 'sync-status';
}

function pad2(n) {
    return String(n).padStart(2, '0');
}

function formatDateKey(y, m, d) {
    return `${y}/${pad2(m)}/${pad2(d)}`;
}

// --- Google 登入與雲端即時監聽 ---
function loginWithGoogle() {
    const provider = new firebase.auth.GoogleAuthProvider();
    auth.signInWithPopup(provider).catch(err => {
        console.error(err);
        if (err.code === 'auth/popup-closed-by-user') return;
        alert('登入失敗：' + (err.message || err.code));
    });
}

function logoutGoogle() {
    if (!confirm('確定要登出嗎？（本機資料仍會保留）')) return;
    auth.signOut();
}

auth.onAuthStateChanged(user => {
    currentUser = user;
    const loginBtn = document.getElementById('login-btn');
    const userInfo = document.getElementById('user-info');
    const userName = document.getElementById('user-name');

    if (unsubscribeFirestore) {
        unsubscribeFirestore();
        unsubscribeFirestore = null;
    }

    if (user) {
        loginBtn.style.display = 'none';
        userInfo.style.display = 'flex';
        userName.innerText = user.displayName || '已登入';
        setSyncStatus('☁️ 正在連線雲端帳本...', true);

        const docRef = db.collection('users').doc(user.uid);
        unsubscribeFirestore = docRef.onSnapshot(doc => {
            if (doc.exists) {
                isApplyingRemote = true;
                appData = Object.assign(getDefaultData(), doc.data());
                try {
                    localStorage.setItem(STORAGE_KEY, JSON.stringify(appData));
                } catch {}
                document.getElementById('rate-story').value = appData.rates.story;
                document.getElementById('rate-post').value = appData.rates.post;
                applyBackground();
                renderHome();
                renderManageList();
                if (document.getElementById('tab-history').classList.contains('active')) {
                    renderHistory();
                }
                isApplyingRemote = false;
                setSyncStatus('☁️ 雲端即時同步中', true);
            } else {
                docRef.set(appData).then(() => {
                    setSyncStatus('☁️ 已建立雲端帳本並同步完成', true);
                });
            }
        }, err => {
            console.error(err);
            setSyncStatus('⚠️ 無法讀取雲端資料，請檢查 Firestore 規則', false);
        });
    } else {
        loginBtn.style.display = 'inline-block';
        userInfo.style.display = 'none';
        setSyncStatus('目前為本機模式（登入即可跨裝置即時同步）', false);
    }
});

// --- 初始化 ---
window.onload = () => {
    const now = new Date();
    document.getElementById('current-date').innerText =
        `今天日期：${formatDateKey(now.getFullYear(), now.getMonth() + 1, now.getDate())}`;
    document.getElementById('rate-story').value = appData.rates.story;
    document.getElementById('rate-post').value = appData.rates.post;
    applyBackground();
    renderHome();
    renderManageList();
};

function switchTab(tab) {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
    document.querySelector(`#tab-${tab}`).classList.add('active');
    const btns = document.querySelectorAll('.tab-btn');
    if (tab === 'home') {
        btns[0].classList.add('active');
        renderHome();
    } else if (tab === 'history') {
        btns[1].classList.add('active');
        renderHistory();
    } else {
        btns[2].classList.add('active');
        renderManageList();
    }
}

// --- 首頁邏輯 ---
function renderHome() {
    applyBackground();
    const listEl = document.getElementById('idol-list');
    const activeIdols = appData.idols.filter(i => !i.archived);

    if (activeIdols.length === 0) {
        listEl.innerHTML = `<div class="empty-state">目前還沒有設定偶像 ✨<br>點選「管理與設定」新增你的第一位偶像吧！</div>`;
        document.getElementById('today-total').innerText = '0';
        return;
    }

    listEl.innerHTML = activeIdols.map(idol => {
        const cnt = appData.todayCounts[idol.id] || { story: 0, post: 0 };
        const avatarHtml = idol.avatar
            ? `<img src="${idol.avatar}" class="idol-avatar" alt="">`
            : `<div class="idol-avatar">${escapeHtml(idol.name.charAt(0))}</div>`;
        return `
            <div class="idol-card">
                <div class="idol-left">
                    ${avatarHtml}
                    <div class="info">
                        <span class="name">${escapeHtml(idol.name)}</span>
                        <div class="individual-count">限動: ${cnt.story} | 貼文: ${cnt.post}</div>
                    </div>
                </div>
                <div class="btns">
                    <button class="btn-story" onclick="addCount('${idol.id}', 'story')">限動+1</button>
                    <button class="btn-post" onclick="addCount('${idol.id}', 'post')">貼文+1</button>
                </div>
            </div>
        `;
    }).join('');

    updateTodayTotal();
}

function addCount(idolId, type) {
    if (!appData.todayCounts[idolId]) {
        appData.todayCounts[idolId] = { story: 0, post: 0 };
    }
    appData.todayCounts[idolId][type]++;
    saveAll();
    renderHome();
}

function updateTodayTotal() {
    let total = 0;
    Object.keys(appData.todayCounts).forEach(id => {
        const cnt = appData.todayCounts[id];
        total += (cnt.story * appData.rates.story) + (cnt.post * appData.rates.post);
    });
    document.getElementById('today-total').innerText = total;
}

function settleDay() {
    const total = parseInt(document.getElementById('today-total').innerText) || 0;
    if (total === 0) return alert('目前還沒有新的紀錄可以結算唷！');

    const now = new Date();
    const dateKey = formatDateKey(now.getFullYear(), now.getMonth() + 1, now.getDate());
    if (!appData.history[dateKey]) appData.history[dateKey] = {};

    Object.keys(appData.todayCounts).forEach(id => {
        const add = appData.todayCounts[id];
        if (!add || (add.story === 0 && add.post === 0)) return;
        const prev = appData.history[dateKey][id] || {
            story: 0,
            post: 0,
            storyRate: appData.rates.story,
            postRate: appData.rates.post
        };
        appData.history[dateKey][id] = {
            story: prev.story + add.story,
            post: prev.post + add.post,
            storyRate: appData.rates.story,
            postRate: appData.rates.post
        };
    });

    appData.todayCounts = {};
    saveAll();
    renderHome();
    alert(`✨ 已成功將 $${total} 存入 ${dateKey} 的帳本！`);
}

// --- 歷史帳本 ---
function calcDayTotal(dayObj) {
    if (!dayObj) return 0;
    let sum = 0;
    Object.values(dayObj).forEach(r => {
        const sr = r.storyRate !== undefined ? r.storyRate : appData.rates.story;
        const pr = r.postRate !== undefined ? r.postRate : appData.rates.post;
        sum += (r.story * sr) + (r.post * pr);
    });
    return sum;
}

function renderHistory() {
    document.getElementById('viewing-month-title').innerText = `${viewingYear} 年 ${viewingMonth} 月`;
    document.getElementById('rank-year-label').innerText = viewingYear;

    const content = document.getElementById('history-content');
    const daysInMonth = new Date(viewingYear, viewingMonth, 0).getDate();
    content.innerHTML = '';

    let monthTotal = 0;
    let yearTotal = 0;
    let allTimeTotal = 0;

    Object.keys(appData.history).forEach(key => {
        const amt = calcDayTotal(appData.history[key]);
        allTimeTotal += amt;
        if (key.startsWith(`${viewingYear}/`)) yearTotal += amt;
    });

    for (let d = 1; d <= daysInMonth; d++) {
        const key = formatDateKey(viewingYear, viewingMonth, d);
        const amt = calcDayTotal(appData.history[key]);
        monthTotal += amt;

        const box = document.createElement('div');
        box.className = `history-box ${amt > 0 ? 'has-data' : ''}`;
        box.innerHTML = `<span class="date-label">${viewingMonth}/${d}</span><span class="amount-label">$${amt}</span>`;
        box.onclick = () => openEdit(key);
        content.appendChild(box);
    }

    document.getElementById('month-total-val').innerText = monthTotal;
    document.getElementById('year-total-val').innerText = yearTotal;
    document.getElementById('all-time-total-val').innerText = allTimeTotal;

    renderRanking();
}

function changeMonth(delta) {
    viewingMonth += delta;
    if (viewingMonth < 1) {
        viewingMonth = 12;
        viewingYear--;
    } else if (viewingMonth > 12) {
        viewingMonth = 1;
        viewingYear++;
    }
    closeEdit();
    renderHistory();
}

function openEdit(dateKey) {
    currentEditingDate = dateKey;
    const wrap = document.getElementById('edit-area-wrap');
    document.getElementById('edit-date-title').innerText = `修改 ${dateKey} 數據`;
    const dayObj = appData.history[dateKey] || {};
    const listArea = document.getElementById('idol-edit-list');

    if (appData.idols.length === 0) {
        listArea.innerHTML = `<p class="hint-text">請先至「管理與設定」新增偶像。</p>`;
    } else {
        listArea.innerHTML = appData.idols.map(idol => {
            const rec = dayObj[idol.id] || { story: 0, post: 0 };
            const tag = idol.archived ? ' (已封存)' : '';
            return `
                <div class="edit-row">
                    <strong>${escapeHtml(idol.name)}${tag}</strong>
                    <div>限動 <input type="number" min="0" id="ed-${idol.id}-s" value="${rec.story}"></div>
                    <div>貼文 <input type="number" min="0" id="ed-${idol.id}-p" value="${rec.post}"></div>
                </div>
            `;
        }).join('');
    }

    wrap.style.display = 'block';
    wrap.scrollIntoView({ behavior: 'smooth' });
}

function confirmEdit() {
    if (!currentEditingDate) return;
    const newDay = {};
    appData.idols.forEach(idol => {
        const sEl = document.getElementById(`ed-${idol.id}-s`);
        const pEl = document.getElementById(`ed-${idol.id}-p`);
        const s = parseInt(sEl?.value) || 0;
        const p = parseInt(pEl?.value) || 0;
        if (s > 0 || p > 0) {
            const prev = (appData.history[currentEditingDate] || {})[idol.id];
            newDay[idol.id] = {
                story: s,
                post: p,
                storyRate: prev?.storyRate ?? appData.rates.story,
                postRate: prev?.postRate ?? appData.rates.post
            };
        }
    });

    if (Object.keys(newDay).length > 0) {
        appData.history[currentEditingDate] = newDay;
    } else {
        delete appData.history[currentEditingDate];
    }

    saveAll();
    closeEdit();
    renderHistory();
    alert(`已更新 ${currentEditingDate} 紀錄！`);
}

function closeEdit() {
    document.getElementById('edit-area-wrap').style.display = 'none';
}

function renderRanking() {
    const stats = {};
    Object.keys(appData.history).forEach(key => {
        if (!key.startsWith(`${viewingYear}/`)) return;
        const dayObj = appData.history[key];
        Object.keys(dayObj).forEach(id => {
            if (!stats[id]) stats[id] = { story: 0, post: 0, total: 0 };
            const r = dayObj[id];
            const sr = r.storyRate !== undefined ? r.storyRate : appData.rates.story;
            const pr = r.postRate !== undefined ? r.postRate : appData.rates.post;
            stats[id].story += r.story;
            stats[id].post += r.post;
            stats[id].total += (r.story * sr) + (r.post * pr);
        });
    });

    const rankEl = document.getElementById('ranking-list');
    const entries = Object.keys(stats)
        .map(id => {
            const idol = appData.idols.find(i => i.id === id);
            return {
                name: idol ? idol.name : '未知對象',
                archived: idol ? idol.archived : false,
                ...stats[id]
            };
        })
        .sort((a, b) => b.total - a.total);

    if (entries.length === 0) {
        rankEl.innerHTML = `<p class="hint-text">這一年還沒有存錢紀錄喔！</p>`;
        return;
    }

    rankEl.innerHTML = entries.map((item, idx) => `
        <div class="rank-row">
            <div>
                <strong>${idx + 1}. ${escapeHtml(item.name)}</strong>${item.archived ? '<span class="badge-archived">已封存</span>' : ''}
                <div class="rank-detail">限動 ${item.story} 則 · 貼文 ${item.post} 篇</div>
            </div>
            <span style="color:var(--gold); font-weight:700;">$${item.total}</span>
        </div>
    `).join('');
}

// --- 管理與設定 ---
function saveRates() {
    const s = parseInt(document.getElementById('rate-story').value);
    const p = parseInt(document.getElementById('rate-post').value);
    if (isNaN(s) || s < 0 || isNaN(p) || p < 0) return alert('請輸入大於或等於0的數字喔！');
    appData.rates.story = s;
    appData.rates.post = p;
    saveAll();
    alert(`已更新金額設定：限動 $${s}、貼文 $${p}`);
}

function addIdol() {
    const input = document.getElementById('new-idol-name');
    const name = input.value.trim();
    if (!name) return alert('請先輸入偶像名字！');
    appData.idols.push({
        id: 'id_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
        name,
        archived: false,
        avatar: ''
    });
    input.value = '';
    saveAll();
    renderManageList();
    renderHome();
}

function toggleArchive(id) {
    const idol = appData.idols.find(i => i.id === id);
    if (!idol) return;
    idol.archived = !idol.archived;
    saveAll();
    renderManageList();
    renderHome();
}

function deleteIdol(id) {
    const idol = appData.idols.find(i => i.id === id);
    if (!idol) return;
    if (!confirm(`確定要永久刪除「${idol.name}」嗎？\n\n${idol.name}所有過去的紀錄與金額都會一併抹除，無法復原喔！`)) return;

    appData.idols = appData.idols.filter(i => i.id !== id);
    if (appData.todayCounts[id]) {
        delete appData.todayCounts[id];
    }
    Object.keys(appData.history).forEach(dateKey => {
        if (appData.history[dateKey][id]) {
            delete appData.history[dateKey][id];
            if (Object.keys(appData.history[dateKey]).length === 0) {
                delete appData.history[dateKey];
            }
        }
    });

    saveAll();
    renderManageList();
    renderHome();
    if (document.getElementById('tab-history').classList.contains('active')) {
        renderHistory();
    }
    alert(`已永久刪除「${idol.name}」及其所有紀錄。`);
}

function renderManageList() {
    const listEl = document.getElementById('manage-idol-list');
    if (appData.idols.length === 0) {
        listEl.innerHTML = `<p class="hint-text">還沒有任何對象，快在上方新增吧！</p>`;
        return;
    }
    listEl.innerHTML = appData.idols.map(idol => {
        const avatarHtml = idol.avatar
            ? `<img src="${idol.avatar}" class="idol-avatar small" alt="">`
            : `<div class="idol-avatar small">${escapeHtml(idol.name.charAt(0))}</div>`;
        return `
            <div class="manage-item">
                <div class="manage-left">
                    ${avatarHtml}
                    <div>
                        <span>${escapeHtml(idol.name)}</span>
                        ${idol.archived ? '<span class="badge-archived">已封存</span>' : ''}
                    </div>
                </div>
                <div class="manage-btns">
                    <label class="small-btn btn-restore file-label" style="margin:0; display:inline-block; width:auto;">
                        換頭貼
                        <input type="file" accept="image/*" onchange="uploadIdolAvatar(event, '${idol.id}')" style="display:none;">
                    </label>
                    <button class="small-btn ${idol.archived ? 'btn-restore' : 'btn-archive'}" onclick="toggleArchive('${idol.id}')">
                        ${idol.archived ? '恢復' : '封存'}
                    </button>
                    ${idol.archived ? `<button class="small-btn btn-delete" onclick="deleteIdol('${idol.id}')">刪除</button>` : ''}
                </div>
            </div>
        `;
    }).join('');
}

// --- 圖片壓縮與套用（相容電腦與 iPhone Safari） ---
function compressImage(file, maxSize, quality, isSquare, callback) {
    if (!file) {
        alert('沒有選到圖片檔案喔！');
        return;
    }

    const reader = new FileReader();
    reader.onload = e => {
        const dataUrl = e.target.result;
        const img = new Image();
        img.onload = () => {
            try {
                const canvas = document.createElement('canvas');
                const ctx = canvas.getContext('2d');
                if (!ctx) throw new Error('瀏覽器不支援 Canvas');

                const w = img.naturalWidth || img.width;
                const h = img.naturalHeight || img.height;
                if (!w || !h) throw new Error('無法取得圖片尺寸');

                if (isSquare) {
                    const size = Math.min(w, h);
                    const sx = (w - size) / 2;
                    const sy = (h - size) / 2;
                    canvas.width = maxSize;
                    canvas.height = maxSize;
                    ctx.drawImage(img, sx, sy, size, size, 0, 0, maxSize, maxSize);
                } else {
                    const ratio = Math.min(maxSize / w, maxSize / h, 1);
                    canvas.width = Math.max(1, Math.round(w * ratio));
                    canvas.height = Math.max(1, Math.round(h * ratio));
                    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                }

                const resultBase64 = canvas.toDataURL('image/jpeg', quality);
                callback(resultBase64);
            } catch (err) {
                if (file.size < 450 * 1024) {
                    callback(dataUrl);
                } else {
                    alert('圖片壓縮失敗：' + err.message + '\n\n請試著換一張檔案小一點的 JPG 或截圖。');
                }
            }
        };
        img.onerror = () => {
            alert('瀏覽器無法讀取這張圖片格式，請換一張 JPG / PNG 或螢幕截圖試試看！');
        };
        img.src = dataUrl;
    };
    reader.onerror = () => {
        alert('檔案讀取失敗，請重試。');
    };
    reader.readAsDataURL(file);
}

function uploadIdolAvatar(event, idolId) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    compressImage(file, 140, 0.7, true, base64 => {
        const idol = appData.idols.find(i => i.id === idolId);
        if (!idol) return;
        idol.avatar = base64;
        saveAll();
        renderManageList();
        renderHome();
        alert('✨ 頭貼已更新！');
    });
    event.target.value = '';
}

function uploadBgImage(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    compressImage(file, 640, 0.6, false, base64 => {
        appData.bgImage = base64;
        applyBackground();
        saveAll();
        alert('✨ 背景圖片已更新！');
    });
    event.target.value = '';
}

function resetBgImage() {
    appData.bgImage = '';
    applyBackground();
    saveAll();
}

function applyBackground() {
    if (appData.bgImage) {
        document.body.style.backgroundImage = `url(${appData.bgImage})`;
        document.body.classList.add('has-custom-bg');
    } else {
        document.body.style.backgroundImage = '';
        document.body.classList.remove('has-custom-bg');
    }
}

// --- 匯出報表與備份 ---
function exportCSV() {
    const stats = {};
    Object.keys(appData.history).forEach(key => {
        if (!key.startsWith(`${viewingYear}/`)) return;
        const dayObj = appData.history[key];
        Object.keys(dayObj).forEach(id => {
            if (!stats[id]) stats[id] = { story: 0, post: 0, total: 0 };
            const r = dayObj[id];
            const sr = r.storyRate !== undefined ? r.storyRate : appData.rates.story;
            const pr = r.postRate !== undefined ? r.postRate : appData.rates.post;
            stats[id].story += r.story;
            stats[id].post += r.post;
            stats[id].total += (r.story * sr) + (r.post * pr);
        });
    });

    let csv = '\uFEFF對象,狀態,限動總數,貼文總數,貢獻金額\n';
    appData.idols.forEach(idol => {
        const s = stats[idol.id] || { story: 0, post: 0, total: 0 };
        csv += `"${idol.name}",${idol.archived ? '已封存' : '追蹤中'},${s.story},${s.post},${s.total}\n`;
    });

    downloadFile(csv, `追星存錢報表_${viewingYear}.csv`, 'text/csv;charset=utf-8;');
}

function exportBackup() {
    const json = JSON.stringify(appData, null, 2);
    const now = new Date();
    const dateTag = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}`;
    downloadFile(json, `star-saving-backup-${dateTag}.json`, 'application/json');
}

function importBackup(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = e => {
        try {
            const imported = JSON.parse(e.target.result);
            if (!imported.idols || !imported.history) throw new Error('格式不符');
            if (!confirm('確定要匯入這個備份檔嗎？這會覆蓋目前的紀錄喔！')) return;
            appData = Object.assign(getDefaultData(), imported);
            applyBackground();
            saveAll();
            document.getElementById('rate-story').value = appData.rates.story;
            document.getElementById('rate-post').value = appData.rates.post;
            renderHome();
            renderManageList();
            alert('備份還原成功！');
        } catch {
            alert('匯入失敗，請確認選擇的是正確的 JSON 備份檔。');
        }
    };
    reader.readAsText(file);
    event.target.value = '';
}

function downloadFile(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

function escapeHtml(str) {
    return str.replace(/[&<>"']/g, m => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[m]);
}