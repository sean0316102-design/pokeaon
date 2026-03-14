// 全域狀態管理
const globalZhDict = {}; // 存放中文名稱的字典 { id: "中文名" }
const GAME_STATE = {
    cards: [],
    currentRotation: 0,
    isDragging: false,
    startX: 0,
    playerCard: null,
    opponentCard: null
};

// DOM 元素
const drawBtn = document.getElementById('draw-btn');
const statusMsg = document.getElementById('status-msg');
const selectionScreen = document.getElementById('selection-screen');
const battleScreen = document.getElementById('battle-screen');
const carouselStage = document.getElementById('carousel-stage');
const battleLog = document.getElementById('battle-log');

// 【1. 核心資料與 GraphQL 預載入】
window.onload = initGame;

async function initGame() {
    try {
        const query = `
            query {
                pokemon_v2_pokemonspeciesname(where: {language_id: {_in: [4, 12]}}) {
                    pokemon_species_id
                    name
                }
            }
        `;
        
        const response = await fetch('https://beta.pokeapi.co/graphql/v1beta', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ query })
        });

        const result = await response.json();
        const namesData = result.data.pokemon_v2_pokemonspeciesname;

        // 整理進字典 (ID 作為 key)
        namesData.forEach(item => {
            globalZhDict[item.pokemon_species_id] = item.name;
        });

        statusMsg.innerText = "圖鑑下載完成！準備好可以抽卡了。";
        statusMsg.style.color = "#2ecc71";
        drawBtn.innerText = "抽取 5 張卡牌";
        drawBtn.disabled = false;
        drawBtn.onclick = handleDrawCards;

    } catch (error) {
        statusMsg.innerText = "圖鑑下載失敗，請重新整理網頁。";
        statusMsg.style.color = "#e74c3c";
        console.error("GraphQL 錯誤:", error);
    }
}

// 輔助函數：取得完整的寶可夢資料 (計算數值)
async function fetchPokemonData(id) {
    const res = await fetch(`https://pokeapi.co/api/v2/pokemon/${id}`);
    const data = await res.json();
    
    // 找出 HP 和 Attack
    const hpStat = data.stats.find(s => s.stat.name === 'hp').base_stat;
    const atkStat = data.stats.find(s => s.stat.name === 'attack').base_stat;
    const types = data.types.map(t => t.type.name);

    return {
        id: data.id,
        engName: data.name.charAt(0).toUpperCase() + data.name.slice(1),
        zhName: globalZhDict[data.id] || "未知寶可夢",
        image: data.sprites.other['official-artwork'].front_default || data.sprites.front_default,
        types: types,
        hp: hpStat * 3,  // 依規格要求：HP * 3
        maxHp: hpStat * 3,
        attack: atkStat  // 依規格要求：Attack
    };
}

// 【2. 第一階段：抽卡與生成 3D 旋轉選卡畫面】
async function handleDrawCards() {
    drawBtn.disabled = true;
    statusMsg.innerText = "正在從全國圖鑑尋找不重複屬性的寶可夢...";
    selectionScreen.style.display = "flex";
    battleScreen.style.display = "none";
    carouselStage.innerHTML = "";
    GAME_STATE.cards = [];

    const usedTypes = new Set();

    // 抽出 5 隻屬性完全不重複的寶可夢
    while (GAME_STATE.cards.length < 5) {
        const randomId = Math.floor(Math.random() * 1025) + 1; // 第一到第九代
        try {
            const pkmn = await fetchPokemonData(randomId);
            
            // 檢查屬性是否重複
            const hasOverlap = pkmn.types.some(type => usedTypes.has(type));
            if (!hasOverlap) {
                GAME_STATE.cards.push(pkmn);
                pkmn.types.forEach(type => usedTypes.add(type));
            }
        } catch (e) {
            console.warn(`獲取 ID ${randomId} 失敗，重試中...`);
        }
    }

    buildCarousel();
    statusMsg.innerText = "左右滑動選擇你的出戰寶可夢！";
}

function buildCarousel() {
    const totalCards = 5;
    const anglePerCard = 360 / totalCards; // 每張卡夾角 72 度
    // 透過數學計算 Z 軸推遠的距離 (Radius)，卡片寬度設約為 220px
    const radius = Math.round((220 / 2) / Math.tan(Math.PI / totalCards)) + 40; 

    GAME_STATE.cards.forEach((card, index) => {
        const cardEl = document.createElement('div');
        cardEl.className = 'card';
        // 套用 CSS 3D 轉換，將卡牌推成圓環狀
        cardEl.style.transform = `rotateY(${index * anglePerCard}deg) translateZ(${radius}px)`;

        cardEl.innerHTML = `
            <img src="${card.image}" alt="${card.zhName}">
            <h3>${card.zhName}</h3>
            <div class="eng-name">${card.engName}</div>
            <div class="types">${card.types.join(' / ')}</div>
            <div class="stats">
                <span class="hp">HP: ${card.hp}</span>
                <span class="atk">ATK: ${card.attack}</span>
            </div>
            <button class="select-btn" onclick="selectCard(${index})">選擇出戰</button>
        `;
        carouselStage.appendChild(cardEl);
    });

    GAME_STATE.currentRotation = 0;
    updateCarouselTransform();
    setupSwipe();
}

// 【跨裝置滑動支援：處理 3D 旋轉】
function setupSwipe() {
    const stage = carouselStage;
    
    const dragStart = (e) => {
        GAME_STATE.isDragging = true;
        // 兼容 Touch 與 Mouse
        GAME_STATE.startX = e.type.includes('mouse') ? e.pageX : e.touches[0].clientX;
        stage.style.transition = 'none'; // 拖曳時取消過場動畫以求即時跟手
    };

    const dragMove = (e) => {
        if (!GAME_STATE.isDragging) return;
        const currentX = e.type.includes('mouse') ? e.pageX : e.touches[0].clientX;
        const deltaX = currentX - GAME_STATE.startX;
        // 靈敏度調整，將水平拖曳距離轉換為旋轉角度
        GAME_STATE.currentRotation += deltaX * 0.3; 
        GAME_STATE.startX = currentX;
        updateCarouselTransform();
    };

    const dragEnd = () => {
        GAME_STATE.isDragging = false;
        stage.style.transition = 'transform 0.4s cubic-bezier(0.25, 0.8, 0.25, 1)';
        // 磁吸效果：自動對齊最近的 72 度倍數
        const snapAngle = Math.round(GAME_STATE.currentRotation / 72) * 72;
        GAME_STATE.currentRotation = snapAngle;
        updateCarouselTransform();
    };

    // 綁定事件
    stage.addEventListener('mousedown', dragStart);
    window.addEventListener('mousemove', dragMove);
    window.addEventListener('mouseup', dragEnd);

    stage.addEventListener('touchstart', dragStart, { passive: true });
    window.addEventListener('touchmove', dragMove, { passive: true });
    window.addEventListener('touchend', dragEnd);
}

function updateCarouselTransform() {
    carouselStage.style.transform = `rotateY(${GAME_STATE.currentRotation}deg)`;
}

// 【3. 第二階段：進入戰鬥與文字紀錄】
async function selectCard(index) {
    GAME_STATE.playerCard = GAME_STATE.cards[index];
    selectionScreen.style.display = "none";
    statusMsg.innerText = "正在為對手抽取寶可夢...";
    
    // 為對手隨機抽一隻
    const randomId = Math.floor(Math.random() * 1025) + 1;
    GAME_STATE.opponentCard = await fetchPokemonData(randomId);

    prepareBattleField();
}

function generateCardHTML(card) {
    return `
        <div class="card" style="position:relative; transform:none; box-shadow: 0 5px 15px rgba(0,0,0,0.8);">
            <img src="${card.image}">
            <h3>${card.zhName}</h3>
            <div class="eng-name">${card.engName}</div>
            <div class="types">${card.types.join(' / ')}</div>
            <div class="stats">
                <span class="hp" id="hp-${card.id}">HP: ${card.hp}</span>
                <span class="atk">ATK: ${card.attack}</span>
            </div>
        </div>
    `;
}

function prepareBattleField() {
    battleScreen.style.display = "flex";
    statusMsg.innerText = "戰鬥開始！";
    battleLog.innerHTML = ""; // 清空之前的戰鬥紀錄

    document.getElementById('player-zone').innerHTML = generateCardHTML(GAME_STATE.playerCard);
    document.getElementById('opponent-zone').innerHTML = generateCardHTML(GAME_STATE.opponentCard);

    startBattle();
}

// 實作 Sleep 函數以製造文字播報停頓感
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function printLog(text, color = "#fff") {
    const p = document.createElement('p');
    p.style.color = color;
    p.innerText = text;
    battleLog.appendChild(p);
    // 自動滾動到最底部
    battleLog.scrollTop = battleLog.scrollHeight;
}

function updateHPUI(card, currentHp) {
    const hpElement = document.getElementById(`hp-${card.id}`);
    if (hpElement) {
        hpElement.innerText = `HP: ${Math.max(0, currentHp)}`;
        if (currentHp <= card.maxHp * 0.3) hpElement.style.color = "#e74c3c"; // 血量低變紅
    }
}

// 回合制戰鬥核心邏輯
async function startBattle() {
    let pCard = { ...GAME_STATE.playerCard };
    let oCard = { ...GAME_STATE.opponentCard };

    await sleep(500);
    printLog(`🔥 戰鬥開始！ ${pCard.zhName} VS ${oCard.zhName} 🔥`, "#f1c40f");
    await sleep(800);

    let turn = 1;

    // 持續互毆直到一方 HP 歸零
    while (pCard.hp > 0 && oCard.hp > 0) {
        printLog(`--- 第 ${turn} 回合 ---`, "#bdc3c7");
        await sleep(600);

        // 玩家攻擊 (加入 80% ~ 120% 的亂數浮動)
        const pDamage = Math.floor(pCard.attack * (0.8 + Math.random() * 0.4));
        oCard.hp -= pDamage;
        printLog(`⚔️ ${pCard.zhName} 發動攻擊！對 ${oCard.zhName} 造成 ${pDamage} 點傷害。`, "#3498db");
        updateHPUI(oCard, oCard.hp);
        await sleep(800);

        if (oCard.hp <= 0) break;

        // 對手攻擊
        const oDamage = Math.floor(oCard.attack * (0.8 + Math.random() * 0.4));
        pCard.hp -= oDamage;
        printLog(`💥 ${oCard.zhName} 反擊！對 ${pCard.zhName} 造成 ${oDamage} 點傷害。`, "#e74c3c");
        updateHPUI(pCard, pCard.hp);
        await sleep(800);

        turn++;
    }

    // 判定勝負
    await sleep(500);
    if (pCard.hp > 0) {
        printLog(`🏆 戰鬥結束！${oCard.zhName} 倒下了，你的 ${pCard.zhName} 獲得了勝利！`, "#2ecc71");
        statusMsg.innerText = "大獲全勝！點擊上方按鈕可以再來一局。";
    } else {
        printLog(`💀 戰鬥結束！你的 ${pCard.zhName} 倒下了，挑戰失敗...`, "#e74c3c");
        statusMsg.innerText = "戰敗了...點擊上方按鈕重新挑戰。";
    }

    // 解鎖抽卡按鈕
    drawBtn.disabled = false;
    drawBtn.innerText = "重新抽取 5 張卡牌";
}