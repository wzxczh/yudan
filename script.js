const app = {
    // --- 1. 核心配置 ---
    // 锁定北京时间 2026-01-01 00:00:00 (+08:00)
    targetDate: new Date('2026-01-01T00:00:00+08:00').getTime(),
    
    state: 'INTRO', // 状态机: INTRO -> LOCKED -> IDENTITY -> MAIN -> DRAW -> GAME
    isDay: false,   // 日夜模式
    dpr: window.devicePixelRatio || 1, // 高清屏适配
    brushColor: '#ffd700', // 当前画笔颜色
    identity: null,        // 身份: 'star' 或 'flower'
    particles: [],         // 粒子数组
    gameItems: [],         // 游戏掉落物数组
    score: 0,
    gameTimer: null,
    pendingBlessing: false, // 是否有待接收的祝福

    // --- 2. 初始化 ---
    init() {
        this.canvas = document.getElementById('world');
        this.ctx = this.canvas.getContext('2d');
        
        // 屏幕适配
        this.resize();
        window.addEventListener('resize', () => this.resize());
        
        // 绑定交互事件
        this.bindEvents();
        
        // 检查外部链接参数 (祝福语)
        this.checkUrlParams();
        
        // 检查本地存储 (胶囊)
        this.checkCapsule();
        
        // 启动动画循环
        this.loop();
        
        // 启动倒计时逻辑
        this.startCountdown();
    },

    resize() {
        this.width = window.innerWidth;
        this.height = window.innerHeight;
        this.canvas.width = this.width * this.dpr;
        this.canvas.height = this.height * this.dpr;
        this.canvas.style.width = this.width + 'px';
        this.canvas.style.height = this.height + 'px';
        this.ctx.scale(this.dpr, this.dpr);
    },

    // --- 3. 仪式感入场 ---
    unlockSite() {
        // 手机震动反馈
        if(navigator.vibrate) navigator.vibrate(50);
        
        const gate = document.getElementById('intro-gate');
        gate.style.transform = 'scale(1.5)';
        gate.style.opacity = '0';
        
        // 尝试播放音乐
        this.toggleMusic(true);
        
        setTimeout(() => {
            gate.style.display = 'none';
            // 入场后进入锁定倒计时状态
            this.state = 'LOCKED';
            
            // 如果链接里带有祝福，延时弹出接收窗口
            if(this.pendingBlessing) {
                setTimeout(() => this.openModal('modal-receive'), 1000);
            }
        }, 1000);
    },

    // --- 4. 状态流转: 倒计时 -> 身份选择 -> 主界面 ---
    timeReached() {
        // 倒计时结束，进入身份选择
        document.getElementById('page-lock').classList.remove('active');
        document.getElementById('page-identity').classList.add('active');
        this.state = 'IDENTITY';
    },

    setIdentity(type) {
        this.identity = type;
        const root = document.documentElement;
        
        if (type === 'star') {
            root.style.setProperty('--accent', '#00f2ff'); // 赛博蓝
            this.brushColor = '#00f2ff';
        } else {
            root.style.setProperty('--accent', '#ff69b4'); // 霓虹粉
            this.brushColor = '#ff69b4';
        }

        // 进入主界面
        document.getElementById('page-identity').classList.remove('active');
        document.getElementById('bottom-controls').style.display = 'flex';
        this.state = 'MAIN';
    },

    // --- 5. 交互事件处理 (修复重点) ---
    bindEvents() {
        // 指纹解锁按钮
        const unlockBtn = document.getElementById('unlock-btn');
        let pressTimer;
        
        const startPress = (e) => {
            if(e.cancelable) e.preventDefault();
            pressTimer = setTimeout(() => this.unlockSite(), 800);
            unlockBtn.style.transform = 'scale(0.9)';
        };
        const endPress = () => {
            clearTimeout(pressTimer);
            unlockBtn.style.transform = 'scale(1)';
        };
        
        unlockBtn.addEventListener('mousedown', startPress);
        unlockBtn.addEventListener('touchstart', startPress, {passive: false});
        unlockBtn.addEventListener('mouseup', endPress);
        unlockBtn.addEventListener('touchend', endPress);

        // 全局画布交互 (鼠标 + 触摸)
        let isDown = false;
        
        const getPos = (e) => {
            const t = e.touches ? e.touches[0] : e;
            return { x: t.clientX, y: t.clientY };
        };

        const onStart = (e) => {
            // 防止点击按钮时触发画画 (事件穿透处理)
            if(e.target.closest('button') || e.target.closest('.modal-content') || e.target.closest('.color-picker') || e.target.closest('.id-card')) return;
            
            const {x, y} = getPos(e);
            
            if(this.state === 'GAME') {
                // 游戏模式：判定点击
                this.checkGameHit(x, y);
            } else if(this.state === 'MAIN') {
                isDown = true;
                // 主界面：允许烟花爆炸 (burst)
                this.createParticles(x, y, 'burst');
            } else if(this.state === 'DRAW') {
                isDown = true;
                // 画画模式：仅允许拖尾 (trail)，禁止爆炸
                this.createParticles(x, y, 'trail');
            }
        };

        const onMove = (e) => {
            if(!isDown) return;
            if(e.cancelable) e.preventDefault(); // 防止滚动
            const {x, y} = getPos(e);
            
            if(this.state === 'MAIN' || this.state === 'DRAW') {
                this.createParticles(x, y, 'trail');
            }
        };

        const onEnd = () => isDown = false;

        window.addEventListener('mousedown', onStart);
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onEnd);
        
        window.addEventListener('touchstart', onStart, {passive:false});
        window.addEventListener('touchmove', onMove, {passive:false});
        window.addEventListener('touchend', onEnd);
    },

    // --- 6. 粒子系统 ---
    createParticles(x, y, type) {
        // 强制修正：画画模式下即使传入burst也转为trail
        if (this.state === 'DRAW' && type === 'burst') type = 'trail';

        const count = type === 'burst' ? 15 : 2;
        let color;
        
        if (this.state === 'DRAW') {
            color = this.brushColor; // 画画模式使用选定颜色
        } else {
            // 主界面烟花颜色根据身份决定
            if (type === 'burst') {
                color = this.identity === 'flower' ? '#ff69b4' : '#00f2ff';
            } else {
                // 拖尾颜色根据日夜模式
                color = this.isDay ? '#333' : '#fff';
            }
        }
        
        for(let i=0; i<count; i++) {
            this.particles.push({
                x, y,
                vx: (Math.random()-0.5) * (type==='burst'?10:2),
                vy: (Math.random()-0.5) * (type==='burst'?10:2),
                life: 1,
                decay: Math.random()*0.02 + 0.01,
                color: color,
                size: Math.random()*3 + (type==='burst'?2:1)
            });
        }
    },

    // --- 7. 功能模块 ---

    // [修复] 社交分享链接生成
    createShareLink() {
        const name = document.getElementById('share-name').value;
        const msg = document.getElementById('share-msg').value;
        
        if(!name || !msg) return alert('请先填写名字和祝福语哦！');
        
        // 获取当前无参数的 URL
        let baseUrl = window.location.href.split('?')[0];
        // 拼接参数
        const fullUrl = `${baseUrl}?from=${encodeURIComponent(name)}&msg=${encodeURIComponent(msg)}`;
        
        // 兼容性复制逻辑
        if (navigator.clipboard && window.isSecureContext) {
            // 现代浏览器 (HTTPS)
            navigator.clipboard.writeText(fullUrl).then(() => {
                alert('✅ 链接已复制！\n\n快去粘贴发送给朋友吧！');
            }).catch(() => {
                this.showManualCopy(fullUrl);
            });
        } else {
            // 本地文件或不支持自动复制的环境
            this.showManualCopy(fullUrl);
        }
    },

    // 手动复制弹窗
    showManualCopy(url) {
        prompt("自动复制受限，请长按下方链接全选复制：", url);
    },

    // 检查是否有收到的祝福
    checkUrlParams() {
        const params = new URLSearchParams(window.location.search);
        const from = params.get('from');
        const msg = params.get('msg');
        if(from && msg) {
            this.pendingBlessing = true;
            document.getElementById('recv-name').innerText = decodeURIComponent(from);
            document.getElementById('recv-msg').innerText = decodeURIComponent(msg);
        }
    },
    
    openShare() { this.openModal('modal-share'); },

    // 画画模式切换
    enterDrawingMode() {
        this.state = 'DRAW';
        document.getElementById('bottom-controls').style.display = 'none';
        document.getElementById('page-draw').classList.add('active');
    },
    exitDrawingMode() {
        this.state = 'MAIN';
        document.getElementById('page-draw').classList.remove('active');
        document.getElementById('bottom-controls').style.display = 'flex';
    },
    setBrushColor(c) {
        this.brushColor = c;
        // 更新UI高亮
        document.querySelectorAll('.color-dot').forEach(d => {
            const isActive = d.style.background.includes(c) || (c==='#ffffff' && d.style.background.includes('255'));
            d.classList.toggle('active', isActive);
        });
    },

    // 时间胶囊
    checkCapsule() {
        const saved = localStorage.getItem('2026_capsule');
        if(saved) {
            const data = JSON.parse(saved);
            document.getElementById('capsule-state-empty').style.display = 'none';
            document.getElementById('capsule-state-sealed').style.display = 'block';
            document.getElementById('capsule-date-display').innerText = '封存时间: ' + data.date;
            document.getElementById('capsule-content-display').innerText = data.text;
        }
    },
    sealCapsule() {
        const text = document.getElementById('capsule-input').value;
        if(!text) return;
        const data = { text: text, date: new Date().toLocaleString() };
        localStorage.setItem('2026_capsule', JSON.stringify(data));
        alert('胶囊已封存，请妥善保管这个网页。');
        this.checkCapsule();
    },
    resetCapsule() {
        if(confirm('确定要销毁旧胶囊吗？')) {
            localStorage.removeItem('2026_capsule');
            document.getElementById('capsule-state-sealed').style.display = 'none';
            document.getElementById('capsule-state-empty').style.display = 'block';
            document.getElementById('capsule-input').value = '';
        }
    },
    openCapsule() { this.openModal('modal-capsule'); },

    // 小游戏
    startGame() {
        if(this.state === 'GAME') return;
        this.state = 'GAME';
        this.score = 0;
        document.getElementById('game-ui').style.display = 'block';
        document.getElementById('bottom-controls').style.display = 'none';
        
        let t = 15;
        this.gameTimer = setInterval(() => {
            t--;
            document.getElementById('game-time').innerText = t;
            if(t<=0) {
                clearInterval(this.gameTimer);
                alert(`时间到！获得 ${this.score} 欧气值`);
                this.state = 'MAIN';
                document.getElementById('game-ui').style.display = 'none';
                document.getElementById('bottom-controls').style.display = 'flex';
                this.gameItems = [];
            }
        }, 1000);
    },
    checkGameHit(x, y) {
        for(let i=this.gameItems.length-1; i>=0; i--) {
            const item = this.gameItems[i];
            const dist = Math.sqrt((x-item.x)**2 + (y-item.y)**2);
            if(dist < 50) {
                this.score += 10;
                document.getElementById('score-val').innerText = this.score;
                this.createParticles(item.x, item.y, 'burst');
                this.gameItems.splice(i, 1);
            }
        }
    },

    // --- 8. 动画循环 ---
    loop() {
        // 背景刷新 (日夜模式)
        this.ctx.fillStyle = this.isDay ? 'rgba(255,255,255,0.2)' : 'rgba(5,5,16,0.2)';
        this.ctx.fillRect(0,0,this.width, this.height);

        // 绘制粒子
        for(let i=this.particles.length-1; i>=0; i--) {
            const p = this.particles[i];
            p.x += p.vx; p.y += p.vy; p.life -= p.decay;
            
            this.ctx.globalAlpha = p.life;
            this.ctx.fillStyle = p.color;
            this.ctx.beginPath();
            this.ctx.arc(p.x, p.y, p.size, 0, Math.PI*2);
            this.ctx.fill();
            
            if(p.life<=0) this.particles.splice(i,1);
        }

        // 绘制游戏物品
        if(this.state === 'GAME') {
            if(Math.random()<0.05) {
                this.gameItems.push({
                    x: Math.random()*this.width,
                    y: -50,
                    content: ['🧧','✨','🍊'][Math.floor(Math.random()*3)],
                    speed: Math.random()*3+2
                });
            }
            this.ctx.globalAlpha = 1;
            this.ctx.font = "30px Arial";
            this.ctx.textAlign = "center";
            for(let i=this.gameItems.length-1; i>=0; i--) {
                const it = this.gameItems[i];
                it.y += it.speed;
                this.ctx.fillText(it.content, it.x, it.y);
                if(it.y > this.height) this.gameItems.splice(i,1);
            }
        }
        
        requestAnimationFrame(() => this.loop());
    },

    // --- 9. 倒计时系统 ---
    startCountdown() {
        const update = () => {
            const now = new Date().getTime();
            const dist = this.targetDate - now;
            
            if(dist > 0) {
                const h = Math.floor(dist/3600000);
                const m = Math.floor((dist%3600000)/60000);
                const s = Math.floor((dist%60000)/1000);
                const days = Math.floor(dist/86400000);
                
                let timeStr = days > 0 
                    ? `${days}d ${h%24}:${m<10?'0'+m:m}:${s<10?'0'+s:s}`
                    : `${h%24}:${m<10?'0'+m:m}:${s<10?'0'+s:s}`;
                    
                document.getElementById('timer').innerText = timeStr;
                requestAnimationFrame(update);
            } else {
                // 倒计时结束
                if (this.state === 'LOCKED') {
                    this.timeReached();
                } else if (this.state === 'INTRO') {
                    requestAnimationFrame(update);
                }
            }
        };
        update();
    },

    // --- 辅助工具 ---
    toggleMusic(force) {
        const a = document.getElementById('bgm');
        if(force || a.paused) a.play().catch(()=>{}); else a.pause();
    },
    toggleDayNight() {
        this.isDay = !this.isDay;
        document.documentElement.setAttribute('data-theme', this.isDay ? 'light' : 'dark');
        document.getElementById('theme-icon').innerText = this.isDay ? '☀️' : '🌙';
    },
    openMovie() {
        if(confirm('元旦放松一下，去放映室看看？')) {
            window.open('https://wzxtv.leleosd.top/', '_blank');
        }
    },
    openModal(id) { document.getElementById(id).classList.add('show'); },
    closeModal(id) { document.getElementById(id).classList.remove('show'); },
    clearCanvas() { this.particles = []; this.ctx.clearRect(0,0,this.width, this.height); }
};

// --- 开发者暗门 ---
// 连续点击倒计时数字 5 次，立即跳过时间
let debugCount = 0;
document.getElementById('timer').addEventListener('click', () => {
    debugCount++;
    if(debugCount === 5) {
        app.targetDate = new Date().getTime() - 1000;
        alert('⏱️ 开发者模式：时间封印解除！');
    }
});

// 启动应用
app.init();