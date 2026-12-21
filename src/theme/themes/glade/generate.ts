/**
 * Paints background images of the Glade theme. Run with Bun after changing
 * this, and commit the images:
 *
 *     bun src/theme/themes/glade/generate.ts
 *
 * The images are drawn as SVG, but saved as bitmaps: browsers are slow to
 * draw the filters that make them look painted, and would do that every
 * time size of an image changes. Chromium is needed to make the bitmaps;
 * set CHROMIUM to its executable if it isn't found.
 *
 * Text of the theme has to be readable on every part of the images, which
 * limits how dark their colors can be; see PAINT.
 */

const WIDTH = 1600;
const HEIGHT = 1000;

/**
 * Random numbers that are the same on every run, so that the images only
 * change when this script does.
 */
function random(seed: number) {
    let state = seed;
    const next = () => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return {
        between: (min: number, max: number) => min + next() * (max - min),
        /** Normally distributed around mean */
        around: (mean: number, deviation: number) =>
            mean +
            deviation *
                Math.sqrt(-2 * Math.log(1 - next())) *
                Math.cos(2 * Math.PI * next()),
        pick: <T>(options: T[]) =>
            options[Math.floor(next() * options.length)] as T,
    };
}

const round = (value: number) => Math.round(value);

function svg(content: string) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" preserveAspectRatio="xMidYMid slice">\n${content}\n</svg>\n`;
}

/**
 * Filter that makes flat shapes look painted: their edges are pushed around
 * by noise, like those of brush strokes, and paint is thinner in places,
 * like watercolor on rough paper. It only ever makes shapes lighter.
 *
 * @param roughness How far edges are pushed, in pixels.
 * @param grain How small the uneven patches of paint are.
 */
function paintFilter(
    id: string,
    roughness: number,
    grain: number,
    seed: number,
) {
    return `<filter id="${id}" x="-10%" y="-10%" width="120%" height="120%">
<feTurbulence type="fractalNoise" baseFrequency="${grain / 3}" numOctaves="3" seed="${seed}" result="edges"/>
<feDisplacementMap in="SourceGraphic" in2="edges" scale="${roughness}" xChannelSelector="R" yChannelSelector="G" result="shape"/>
<feTurbulence type="fractalNoise" baseFrequency="${grain}" numOctaves="2" seed="${seed + 1}"/>
<feColorMatrix type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 2.2 0 0 0 -.35" result="thickness"/>
<feComposite in="shape" in2="thickness" operator="in"/>
</filter>`;
}

/**
 * Paints used in the images. Text has to be readable even where paint is
 * at its thickest, which limits how dark the paints can be.
 */
const PAINT = {
    leaf: ['#cbe0ae', '#d2e4b6', '#c9e1ca', '#d9e8c3'],
    sunlitLeaf: ['#dfe6a8', '#f2e6ad'],
    bark: ['#d8dac3', '#dcdbc9'],
    light: '#fffdf0',
    warmLight: '#fff6cf',
    ring: '#cddeb3',
};

/**
 * Darkest that a paint may be, as relative luminance (of WCAG). On this,
 * names of authors, which are the lightest text that must have contrast of
 * 4.5:1, still have it.
 */
const MIN_LUMINANCE = 0.68;

function luminance(color: string) {
    const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
        const value = Number.parseInt(color.slice(i, i + 2), 16) / 255;
        return value <= 0.04045
            ? value / 12.92
            : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

for (const color of Object.values(PAINT).flat()) {
    if (luminance(color) < MIN_LUMINANCE) {
        throw new Error(`Paint ${color} is too dark for text to be read on it`);
    }
}

/**
 * Background of conversations: a clearing, painted loosely. Trunks and
 * foliage are at the edges, and sunlight falls to the middle, where the
 * messages are.
 */
function chatCanvas() {
    const rng = random(7);
    type Point = [x: number, y: number];

    // Where foliage grows: strips along the edges, and clumps in corners
    const left = (depth: number) => (): Point => [
        rng.between(-40, depth),
        rng.between(-40, HEIGHT + 40),
    ];
    const right = (depth: number) => (): Point => [
        rng.between(WIDTH - depth, WIDTH + 40),
        rng.between(-40, HEIGHT + 40),
    ];
    const top = (depth: number) => (): Point => [
        rng.between(-40, WIDTH + 40),
        rng.between(-50, depth),
    ];
    const corner = (x: number, y: number, spread: number) => (): Point => [
        rng.around(x, spread),
        rng.around(y, spread),
    ];

    /**
     * Short strokes of a brush, each a little different.
     */
    const dabs = (
        count: number,
        place: () => Point,
        length: [min: number, max: number],
        opacity: [min: number, max: number],
    ) =>
        Array.from({ length: count }, () => {
            const [x, y] = place().map(round) as Point;
            const rx = rng.between(...length);
            const ry = rx * rng.between(0.3, 0.55);
            return `<ellipse rx="${round(rx)}" ry="${round(ry)}" opacity="${rng.between(...opacity).toFixed(1)}" transform="translate(${x} ${y})rotate(${round(rng.between(-70, 70))})"/>`;
        }).join('');

    // Masses of leaves far away, as washes of thin paint
    const washes = PAINT.leaf
        .map((color, i) => {
            const place = [left(230), right(230), top(60), left(150)][
                i
            ] as () => Point;
            return `<g fill="${color}">${dabs(9, place, [120, 200], [0.35, 0.6])}</g>`;
        })
        .join('');
    const cornerWashes = `<g fill="${PAINT.leaf[2]}">${dabs(5, corner(0, 0, 130), [130, 210], [0.4, 0.6])}${dabs(5, corner(WIDTH, 0, 130), [130, 210], [0.4, 0.6])}</g>`;

    // Trunks: a few long strokes next to each other
    const trunks = [
        [52, 30, -1.5],
        [158, 16, 1],
        [240, 10, -0.6],
        [WIDTH - 64, 28, 1.2],
        [WIDTH - 176, 15, -1],
        [WIDTH - 252, 9, 0.8],
    ]
        .map(([x = 0, width = 0, tilt = 0]) =>
            [-0.3, 0.1, 0.35]
                .map((offset, i) => {
                    const strokeX = round(x + offset * width);
                    const bend = round(rng.between(-14, 14));
                    return `<path d="M${strokeX} -40Q${strokeX + bend} ${HEIGHT / 2} ${strokeX} ${HEIGHT + 40}" stroke="${rng.pick(PAINT.bark)}" stroke-width="${round(width * (i === 1 ? 0.7 : 0.45))}" opacity="${rng.between(0.45, 0.8).toFixed(2)}" transform="rotate(${tilt} ${x} ${HEIGHT / 2})"/>`;
                })
                .join(''),
        )
        .join('');

    // Leaves near the viewer, as separate strokes in a few greens
    const leaves = PAINT.leaf
        .map(
            (color) =>
                `<g fill="${color}">${dabs(19, left(150), [18, 44], [0.45, 0.85])}${dabs(19, right(150), [18, 44], [0.45, 0.85])}${dabs(10, top(28), [20, 46], [0.45, 0.85])}${dabs(5, corner(40, HEIGHT - 30, 80), [18, 40], [0.45, 0.8])}${dabs(5, corner(WIDTH - 40, HEIGHT - 30, 80), [18, 40], [0.45, 0.8])}</g>`,
        )
        .join('');
    // A few leaves catch the sun
    const sunlitLeaves = PAINT.sunlitLeaf
        .map(
            (color) =>
                `<g fill="${color}">${dabs(10, left(190), [12, 28], [0.6, 0.95])}${dabs(10, right(190), [12, 28], [0.6, 0.95])}${dabs(6, top(50), [12, 28], [0.6, 0.95])}</g>`,
        )
        .join('');

    // Light: shafts that come through the canopy, and spots on the ground
    const shafts = [
        [520, 70, 250],
        [800, 110, 330],
        [1090, 60, 210],
    ]
        .map(
            ([x = 0, width = 0, reach = 0]) =>
                `<polygon points="${x},-40 ${x + width},-40 ${x + width - reach},${HEIGHT + 40} ${x - reach - width},${HEIGHT + 40}"/>`,
        )
        .join('');
    const spots = Array.from({ length: 16 }, () => {
        const x = round(rng.between(280, WIDTH - 280));
        const y = round(rng.between(90, HEIGHT - 60));
        const rx = rng.between(36, 100);
        const ry = rx * rng.between(0.4, 0.7);
        return `<ellipse rx="${round(rx)}" ry="${round(ry)}" transform="translate(${x} ${y})rotate(${round(rng.between(-25, 25))})"/>`;
    }).join('');

    return svg(`<defs>
${paintFilter('wash', 70, 0.012, 3)}
${paintFilter('stroke', 22, 0.035, 5)}
${paintFilter('bark', 12, 0.02, 9)}
<radialGradient id="sun" cx="50%" cy="34%" r="60%"><stop offset="0" stop-color="${PAINT.light}" stop-opacity=".95"/><stop offset=".55" stop-color="${PAINT.light}" stop-opacity=".4"/><stop offset="1" stop-color="${PAINT.light}" stop-opacity="0"/></radialGradient>
<filter id="glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="18"/></filter>
</defs>
<g filter="url(#wash)">${washes}${cornerWashes}</g>
<g fill="none" stroke-linecap="round" filter="url(#bark)">${trunks}</g>
<g filter="url(#stroke)">${leaves}${sunlitLeaves}</g>
<rect width="${WIDTH}" height="${HEIGHT}" fill="url(#sun)"/>
<g fill="${PAINT.light}" opacity=".35" filter="url(#glow)">${shafts}</g>
<g fill="${PAINT.warmLight}" opacity=".6" filter="url(#glow)">${spots}</g>`);
}

/**
 * Background of graphs: growth rings of a tree, painted with a thin brush
 * over washes of color.
 */
function graphCanvas() {
    const rng = random(11);
    const centerX = 430;
    const centerY = 640;
    const points = 18;

    // Waves that push all rings out of round in the same directions
    const waves = [2, 3, 5].map((frequency) => ({
        frequency,
        phase: rng.between(0, 2 * Math.PI),
        strength: rng.between(0.6, 1.4),
    }));

    const ring = (radius: number, wobble: number) => {
        const outline = Array.from({ length: points }, (_, i) => {
            const angle = (2 * Math.PI * i) / points;
            const push = waves.reduce(
                (sum, wave) =>
                    sum +
                    wave.strength *
                        Math.sin(
                            wave.frequency * angle + wave.phase + radius / 260,
                        ),
                0,
            );
            const r =
                radius * (1 + 0.035 * push) +
                wobble * Math.sin(7 * angle + radius / 40);
            return [
                centerX + r * 1.12 * Math.cos(angle),
                centerY + r * 0.92 * Math.sin(angle),
            ] as const;
        });
        // Smooth closed curve through the points (Catmull-Rom spline)
        const at = (i: number) =>
            outline[(i + points) % points] as readonly [number, number];
        let path = `M${round(at(0)[0])} ${round(at(0)[1])}`;
        for (let i = 0; i < points; i++) {
            const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
            path += `C${round(p1[0] + (p2[0] - p0[0]) / 6)} ${round(p1[1] + (p2[1] - p0[1]) / 6)} ${round(p2[0] - (p3[0] - p1[0]) / 6)} ${round(p2[1] - (p3[1] - p1[1]) / 6)} ${round(p2[0])} ${round(p2[1])}`;
        }
        return `${path}Z`;
    };

    // Each ring is drawn once with a thin brush, and some again as a wash
    let shapes = '';
    let lines = '';
    let washes = '';
    let count = 0;
    for (let radius = 26; radius < 1500; radius += rng.between(30, 58)) {
        const id = `r${count++}`;
        shapes += `<path id="${id}" d="${ring(radius, rng.between(0, 3))}"/>`;
        lines += `<use href="#${id}" stroke-width="${rng.pick([1.5, 2, 2, 3, 4.5])}" opacity="${rng.between(0.5, 1).toFixed(1)}"/>`;
        // Some years were better than others
        if (rng.between(0, 1) < 0.4) {
            washes += `<use href="#${id}" stroke-width="${round(rng.between(18, 44))}" opacity="${rng.between(0.2, 0.45).toFixed(2)}"/>`;
        }
    }

    return svg(`<defs>
${paintFilter('wash', 40, 0.012, 4)}
${paintFilter('line', 9, 0.03, 6)}
${shapes}
</defs>
<g fill="none" stroke="${PAINT.ring}" filter="url(#wash)">${washes}</g>
<g fill="none" stroke="${PAINT.ring}" stroke-linecap="round" filter="url(#line)">${lines}</g>
<circle cx="${centerX}" cy="${centerY}" r="8" fill="${PAINT.ring}" filter="url(#line)"/>`);
}

/**
 * How large the bitmaps are, compared to the drawings. They are soft enough
 * to be stretched over larger screens than this.
 */
const SCALE = 1.5;

/**
 * Quality of the bitmaps, from 0 to 1. Lower makes them smaller.
 */
const QUALITY = 0.8;

/**
 * Makes a bitmap of an SVG image by having a browser draw it.
 * @param background Color to draw the image on.
 * @returns The image as WebP.
 */
async function rasterize(
    image: string,
    background: string,
): Promise<Uint8Array> {
    const browser = [
        process.env.CHROMIUM,
        'chromium',
        'chromium-browser',
        'google-chrome',
    ].find((name) => name && Bun.which(name));
    if (!browser) {
        throw new Error('Chromium not found; set CHROMIUM to its executable');
    }

    // The page draws the image on a canvas, and leaves the result as its
    // content for us to read
    const source = `data:image/svg+xml;base64,${Buffer.from(image).toString('base64')}`;
    const page = `<!doctype html><img id="image" src="${source}"><script>
        onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = ${WIDTH * SCALE};
            canvas.height = ${HEIGHT * SCALE};
            const context = canvas.getContext('2d');
            context.fillStyle = '${background}';
            context.fillRect(0, 0, canvas.width, canvas.height);
            context.drawImage(image, 0, 0, canvas.width, canvas.height);
            document.body.textContent = canvas.toDataURL('image/webp', ${QUALITY});
        };
    </script>`;
    const pagePath = `${import.meta.dir}/.rasterize.html`;
    await Bun.write(pagePath, page);
    try {
        const output =
            await Bun.$`${browser} --headless --disable-gpu --virtual-time-budget=10000 --dump-dom ${`file://${pagePath}`}`
                .quiet()
                .text();
        const encoded = output.match(/data:image\/webp;base64,([^<]+)/)?.[1];
        if (!encoded) {
            throw new Error('Browser did not draw the image');
        }
        return Buffer.from(encoded, 'base64');
    } finally {
        await Bun.file(pagePath).delete();
    }
}

// Images are drawn on the colors that the theme has behind them (surface
// and surface-sunken); saving them without transparency makes them smaller
await Bun.write(
    new URL('./chat.webp', import.meta.url),
    await rasterize(chatCanvas(), '#f6f8eb'),
);
await Bun.write(
    new URL('./graph.webp', import.meta.url),
    await rasterize(graphCanvas(), '#e8f0dc'),
);
