const cv = document.getElementById('loginCanvas');
if (cv) {
    const cx = cv.getContext('2d');
    let W, H;

    function rsz() {
        W = cv.width = window.innerWidth;
        H = cv.height = window.innerHeight;
    }
    rsz();
    window.addEventListener('resize', rsz);

    /* ── Stars / particles ── */
    class Star {
        constructor() { this.init(); }
        init() {
            this.x = Math.random() * W;
            this.y = Math.random() * H;
            this.vx = (Math.random() - .5) * .3;
            this.vy = (Math.random() - .5) * .3;
            this.r = Math.random() * 1.8 + .3;
            this.life = Math.random();
            this.dlif = (Math.random() * .003 + .001) * (Math.random() > .5 ? 1 : -1);
            
            // Colores dinámicos basados en CSS variables si es posible, o fijos
            const rnd = Math.random();
            this.c = rnd > .6 ? '0,214,143' : rnd > .3 ? '59,130,246' : '251,191,36';
        }
        tick() {
            this.x += this.vx;
            this.y += this.vy;
            this.life += this.dlif;
            if (this.life > 1 || this.life < 0) this.dlif *= -1;
            if (this.x < 0) this.x = W;
            if (this.x > W) this.x = 0;
            if (this.y < 0) this.y = H;
            if (this.y > H) this.y = 0;
        }
    }

    const stars = [];
    for (let i = 0; i < 160; i++) stars.push(new Star());

    /* ── Orbiting rings ── */
    const rings = [
        { cx: .15, cy: .3, r: 180, speed: .0003, a: 0, color: '0,214,143' },
        { cx: .85, cy: .7, r: 220, speed: -.0002, a: Math.PI, color: '59,130,246' },
        { cx: .5, cy: .85, r: 140, speed: .0004, a: Math.PI / 2, color: '251,191,36' },
    ];

    /* ── Draw loop ── */
    function draw() {
        if (document.getElementById('loginScreen').classList.contains('hidden')) return;

        cx.clearRect(0, 0, W, H);

        /* rings + orbiting dots */
        rings.forEach(rg => {
            rg.a += rg.speed;
            const rx = rg.cx * W;
            const ry = rg.cy * H;

            /* ring track */
            cx.beginPath();
            cx.arc(rx, ry, rg.r, 0, Math.PI * 2);
            cx.strokeStyle = `rgba(${rg.color},.05)`;
            cx.lineWidth = 1;
            cx.stroke();

            /* orbiting dot */
            const dx = rx + Math.cos(rg.a) * rg.r;
            const dy = ry + Math.sin(rg.a) * rg.r;

            cx.beginPath();
            cx.arc(dx, dy, 3, 0, Math.PI * 2);
            cx.fillStyle = `rgba(${rg.color},.75)`;
            cx.fill();

            /* dot glow */
            const gr = cx.createRadialGradient(dx, dy, 0, dx, dy, 14);
            gr.addColorStop(0, `rgba(${rg.color},.32)`);
            gr.addColorStop(1, `rgba(${rg.color},0)`);
            cx.beginPath();
            cx.arc(dx, dy, 14, 0, Math.PI * 2);
            cx.fillStyle = gr;
            cx.fill();
        });

        /* particle connections */
        for (let i = 0; i < stars.length; i++) {
            for (let j = i + 1; j < stars.length; j++) {
                const d = Math.hypot(stars[i].x - stars[j].x, stars[i].y - stars[j].y);
                if (d < 90) {
                    cx.beginPath();
                    cx.strokeStyle = `rgba(0,214,143,${(1 - d / 90) * .12})`;
                    cx.lineWidth = .5;
                    cx.moveTo(stars[i].x, stars[i].y);
                    cx.lineTo(stars[j].x, stars[j].y);
                    cx.stroke();
                }
            }
        }

        /* particles */
        stars.forEach(s => {
            s.tick();
            cx.beginPath();
            cx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
            cx.fillStyle = `rgba(${s.c},${s.life * .5 + .1})`;
            cx.fill();
        });

        requestAnimationFrame(draw);
    }

    draw();
}
