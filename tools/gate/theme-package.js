'use strict';

/**
 * The gate for community themes: what a stranger's theme may hold, and nothing else.
 *
 * It never passes its input on. It builds a new theme from the values it recognises, so anything
 * it does not know cannot get through. What it lets by is colours, numbers, short plain text and
 * still pictures: nothing in it runs, and nothing in it names another computer (a CSS url() in a
 * colour would load a picture from a stranger's server every time the theme is used).
 *
 * The same file runs in the app, before sharing and again before installing, and in the themes
 * repository (theme-store/tools), so it needs neither Electron nor any package.
 */

const FORMAT = 'sameko-theme';
const INDEX_FORMAT = 'sameko-theme-index';
const FORMAT_VERSION = 1;

const KB = 1024;
const MB = 1024 * KB;

/** The pictures of a theme: their file names in the repository and their limits. */
const IMAGES = {
    appBackground: { file: 'app.webp', maxBytes: 4 * MB, maxSide: 2560 },
    editorBackground: { file: 'editor.webp', maxBytes: 3 * MB, maxSide: 2560 },
    thumb: { file: 'thumb.webp', maxBytes: 96 * KB, maxSide: 640 },
};
const BACKGROUNDS = ['appBackground', 'editorBackground'];

/** A shared file: the pictures as base64 and some room for the colours. */
const MAX_PACKAGE_BYTES = 11 * MB;
const MAX_INDEX_BYTES = 8 * MB;
const MAX_THEMES = 2000;

const TEXT = { name: 40, author: 30, description: 120 };
const MAX_TAGS = 3;
const EDITOR_COLORS = [
    'background', 'foreground', 'lineHighlight', 'selection', 'cursor',
    'lineNumber', 'lineNumberActive', 'scrollbar', 'scrollbarHover', 'scrollbarActive',
];
const SYNTAX = ['comment', 'keyword', 'string', 'escape', 'number', 'type', 'function', 'variable', 'operator', 'bracket'];
const MAX_BRACKET_PAIRS = 6;
/** Looks that component CSS knows by name (@container style(--component-style: …)). */
const COMPONENT_STYLES = ['kawaii-light', 'sakura', 'nord'];
/** Without these the app falls back to colours of its own, which may not be readable on the theme's. */
const REQUIRED_COLORS = ['accent', 'textPrimary', 'textSecondary', 'bgPanel', 'editorBg'];
const REQUIRED_EDITOR = ['background', 'foreground'];

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_ID = 40;
// Folder names Windows cannot create.
const RESERVED_ID = /^(?:con|prn|aux|nul|com\d|lpt\d)$/;
const SHA256 = /^[0-9a-f]{64}$/;

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const SYNTAX_COLOR = /^#?(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const ALPHA = '(?:0|1|0?\\.\\d{1,6}|1\\.0{1,6})';
const RGB = `rgba?\\(\\s*\\d{1,3}\\s*,\\s*\\d{1,3}\\s*,\\s*\\d{1,3}\\s*(?:,\\s*${ALPHA}\\s*)?\\)`;
const RGB_COLOR = new RegExp(`^${RGB}$`, 'i');
const LENGTH = '-?\\d{1,3}(?:\\.\\d{1,3})?(?:px)?';
const SHADOW = new RegExp(`^(?:inset )?${LENGTH}(?: ${LENGTH}){1,3} (?:#[0-9a-f]{3,8}|${RGB})$`, 'i');
const POSITION = /^(?:left|center|right|\d{1,3}%)(?: (?:top|center|bottom|\d{1,3}%))?$/;
const RGB_CHANNELS = /^\d{1,3}, ?\d{1,3}, ?\d{1,3}$/;
const FONT_STYLES = ['', 'italic', 'bold', 'italic bold', 'bold italic'];

// Letters of any script, digits, emoji and everyday punctuation. Not in it: control characters
// (they can reverse or hide text) and what HTML and Markdown give a meaning to.
const PLAIN_TEXT = /^[\p{L}\p{M}\p{N}\p{Extended_Pictographic} .,'"!?&+()%:;~_\-‘’“”…–—·・，。！？、（）：；《》「」『』【】～]+$/u;
// Letters and marks that show nothing, such as the Hangul filler: a name could look empty or like
// another one. Only the one that turns a sign into an emoji (U+FE0F) stays.
const INVISIBLE = /(?!\uFE0F)\p{Default_Ignorable_Code_Point}/u;
const TOO_MANY_MARKS = /\p{M}{4,}/u;
const LINK = /[\p{L}\p{N}-]\.\p{L}{2,}/u;

const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const isObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
// RegExp.test() turns its argument into text, so ['#fff'] would pass for a colour.
const matches = (pattern, value) => typeof value === 'string' && pattern.test(value);
const isColor = (value) => matches(HEX_COLOR, value) || (matches(RGB_COLOR, value) && value.length <= 64);

function isShadow(value) {
    if (typeof value !== 'string' || value.length > 240) return false;
    if (value === 'none') return true;
    const layers = value.split(/, ?(?![^(]*\))/);
    return layers.length <= 4 && layers.every(layer => SHADOW.test(layer));
}

/** [r, g, b, a] of a colour isColor() accepts (channels 0-255, alpha 0-1). */
function channels(color) {
    if (color.startsWith('#')) {
        let hex = color.slice(1);
        if (hex.length <= 4) hex = hex.replace(/./g, c => c + c);
        const at = (i) => parseInt(hex.slice(i, i + 2), 16);
        return [at(0), at(2), at(4), hex.length === 8 ? at(6) / 255 : 1];
    }
    const [r, g, b, a = 1] = color.match(/[\d.]+/g).map(Number);
    return [Math.min(255, r), Math.min(255, g), Math.min(255, b), a];
}

const over = (top, below) => [0, 1, 2].map(i => top[i] * top[3] + below[i] * (1 - top[3])).concat(1);

/** WCAG contrast of two opaque colours, 1 to 21. */
function contrast(a, b) {
    const light = (c) => {
        const [r, g, b2] = c.slice(0, 3).map(v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
        return 0.2126 * r + 0.7152 * g + 0.0722 * b2;
    };
    const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
}

/** A theme whose text cannot be read leaves its user unable to find the way back. */
const MIN_CONTRAST = 2.5;

/** The folder name for a theme's name ("Hoa Anh Đào" -> "hoa-anh-dao"), or '' when no Latin letter is in it. */
function slugOf(name) {
    const slug = (typeof name === 'string' ? name : '').normalize('NFKD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd')
        .toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, MAX_ID).replace(/^-+|-+$/g, '');
    return isId(slug) ? slug : '';
}

function isId(id) {
    return matches(ID, id) && id.length <= MAX_ID && !RESERVED_ID.test(id);
}

/**
 * The size of a still, lossy, opaque WebP that holds nothing else, or an Error saying what is
 * wrong. One kind of picture, the plainest one, keeps what a stranger can feed the decoder small;
 * the app re-encodes every picture to it before sharing (theme-share.js), so honest themes pass.
 */
function checkImage(bytes, kind) {
    const limit = own(IMAGES, kind) ? IMAGES[kind] : null;
    if (!limit) throw new Error('unknown picture');
    if (!Buffer.isBuffer(bytes) || bytes.length < 30) throw new Error('not a WebP picture');
    if (bytes.length > limit.maxBytes) throw new Error('picture too large');
    if (bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.toString('latin1', 8, 16) !== 'WEBPVP8 ') {
        throw new Error('not a plain WebP picture');
    }
    // The one chunk fills the file: nothing is hidden behind the picture.
    const chunk = bytes.readUInt32LE(16);
    if (bytes.readUInt32LE(4) !== bytes.length - 8 || 20 + chunk + (chunk & 1) !== bytes.length) {
        throw new Error('picture has other data in it');
    }
    const keyFrame = (bytes[20] & 1) === 0;
    if (!keyFrame || bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) throw new Error('damaged picture');
    const width = bytes.readUInt16LE(26) & 0x3fff;
    const height = bytes.readUInt16LE(28) & 0x3fff;
    if (Math.min(width, height) < 16 || Math.max(width, height) > limit.maxSide) throw new Error('picture has the wrong size');
    return { width, height };
}

/**
 * A WebP reduced to its picture, as checkImage() wants it: Chromium's encoder adds a colour
 * profile. Anything else comes back as it was, for checkImage() to refuse.
 */
function plainWebp(bytes) {
    if (bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.toString('latin1', 8, 16) !== 'WEBPVP8X') return bytes;
    for (let at = 12, end; at + 8 <= bytes.length; at = end) {
        const size = bytes.readUInt32LE(at + 4);
        end = at + 8 + size + (size & 1);
        if (bytes.toString('latin1', at, at + 4) !== 'VP8 ') continue;
        const header = Buffer.from('RIFF\0\0\0\0WEBP', 'latin1');
        header.writeUInt32LE(4 + end - at, 4);
        return Buffer.concat([header, bytes.subarray(at, end)]);
    }
    return bytes;
}

/**
 * @param {object} options
 * @param {object} options.definitions ThemeTokens.definitions: the colours and numbers a theme may set
 * @param {string[]} options.tags the names in ThemeTokens.tags, the only words a theme can be tagged with
 * @param {string[]} options.bundled pictures and videos that come with the app, which a theme may name
 */
function createThemePackage({ definitions, tags, bundled }) {
    const bundledFiles = new Set(bundled);

    /**
     * The theme rebuilt from what was recognised, and what was wrong with the rest.
     * @param {object} input
     * @param {object} [options]
     * @param {boolean} [options.allowUnknown] skip unknown names instead of reporting them: a theme
     *   made with a newer app, read by an older one
     * @returns {{theme: object, problems: string[]}}
     */
    function checkTheme(input, { allowUnknown = false } = {}) {
        const problems = [];
        const bad = (where, what) => { problems.push(`${where} ${what}`); };
        const unknown = (where) => { if (!allowUnknown) bad(where, 'is not allowed'); };
        if (!isObject(input)) return { theme: null, problems: ['the theme is not an object'] };
        for (const key of Object.keys(input)) {
            if (!['name', 'author', 'description', 'type', 'tags', 'colors', 'editor'].includes(key)) unknown(shown(key));
        }

        const text = (key, required) => {
            const value = own(input, key) ? input[key] : '';
            if (typeof value !== 'string') { bad(key, 'is not text'); return ''; }
            if (!value) { if (required) bad(key, 'is missing'); return ''; }
            if ([...value].length > TEXT[key]) bad(key, 'is too long');
            else if (value !== value.normalize('NFC') || value !== value.trim() || /\s{2}/.test(value)
                || !PLAIN_TEXT.test(value) || INVISIBLE.test(value) || TOO_MANY_MARKS.test(value)) bad(key, 'has characters that are not allowed');
            else if (LINK.test(value)) bad(key, 'has a link in it');
            else return value;
            return '';
        };
        const theme = { name: text('name', true), author: text('author', true), description: text('description', false) };
        theme.type = input.type;
        if (input.type !== 'dark' && input.type !== 'light') { bad('type', 'is neither dark nor light'); theme.type = 'dark'; }

        theme.tags = [];
        const given = own(input, 'tags') ? input.tags : [];
        if (!Array.isArray(given) || given.length > MAX_TAGS || !given.every(tag => typeof tag === 'string')) bad('tags', 'has a value that is not allowed');
        else if (!given.length) bad('tags', 'is missing');
        else {
            for (const tag of given) if (!tags.includes(tag)) unknown('tags.' + shown(tag));
            theme.tags = tags.filter(tag => given.includes(tag));
        }

        theme.colors = {};
        const colors = own(input, 'colors') ? input.colors : null;
        if (!isObject(colors)) bad('colors', 'is missing');
        else {
            for (const key of Object.keys(colors)) {
                if (key !== 'appOverlay' && !own(definitions, key)) unknown('colors.' + shown(key));
            }
            // In the definitions' order, so the same theme always gives the same file.
            for (const key of ['appOverlay', ...Object.keys(definitions)]) {
                if (!own(colors, key)) continue;
                const value = colors[key];
                if (validToken(key, value)) theme.colors[key] = value;
                else bad('colors.' + key, 'has a value that is not allowed');
            }
            for (const key of REQUIRED_COLORS) if (!own(colors, key)) bad('colors.' + key, 'is missing');
        }

        theme.editor = {};
        const editor = own(input, 'editor') ? input.editor : null;
        if (!isObject(editor)) bad('editor', 'is missing');
        else checkEditor(editor, theme.editor, bad, unknown);

        if (!problems.length) for (const [where, ratio] of unreadable(theme)) {
            bad(where, `is too hard to read on its background (contrast ${ratio.toFixed(1)}, needs ${MIN_CONTRAST})`);
        }
        return { theme, problems };
    }

    function validToken(key, value) {
        if (key === 'appOverlay') return value === 'none' || matches(RGB_CHANNELS, value);
        const within = (max) => typeof value === 'number' && value >= 0 && value <= max;
        switch (definitions[key].type) {
            case 'color': return isColor(value);
            case 'opacity': case 'blur': return within(100);
            case 'brightness': return within(200);
            case 'position': return matches(POSITION, value);
            case 'image': return typeof value === 'string'
                && (value === '' || value === IMAGES[key]?.file || bundledFiles.has(value));
            case 'raw': return key === 'componentStyle' ? COMPONENT_STYLES.includes(value) : isShadow(value);
            default: return false;
        }
    }

    function checkEditor(editor, out, bad, unknown) {
        for (const key of Object.keys(editor)) {
            if (!['base', 'inherit', 'bracketPairs', 'syntax', ...EDITOR_COLORS].includes(key)) unknown('editor.' + shown(key));
        }
        if (editor.base === 'vs' || editor.base === 'vs-dark') out.base = editor.base;
        else bad('editor.base', 'is neither vs nor vs-dark');
        if (own(editor, 'inherit')) {
            if (typeof editor.inherit === 'boolean') out.inherit = editor.inherit;
            else bad('editor.inherit', 'has a value that is not allowed');
        }
        for (const key of EDITOR_COLORS) {
            if (!own(editor, key)) { if (REQUIRED_EDITOR.includes(key)) bad('editor.' + key, 'is missing'); continue; }
            if (isColor(editor[key])) out[key] = editor[key];
            else bad('editor.' + key, 'has a value that is not allowed');
        }
        if (own(editor, 'bracketPairs')) {
            const pairs = editor.bracketPairs;
            if (Array.isArray(pairs) && pairs.length <= MAX_BRACKET_PAIRS && pairs.every(isColor)) out.bracketPairs = [...pairs];
            else bad('editor.bracketPairs', 'has a value that is not allowed');
        }
        out.syntax = {};
        if (!isObject(editor.syntax)) { bad('editor.syntax', 'is missing'); return; }
        for (const key of Object.keys(editor.syntax)) if (!SYNTAX.includes(key)) unknown('editor.syntax.' + shown(key));
        for (const key of SYNTAX) {
            if (!own(editor.syntax, key)) continue;
            const entry = editor.syntax[key];
            const where = 'editor.syntax.' + key;
            if (!isObject(entry) || !matches(SYNTAX_COLOR, entry.color)
                || (own(entry, 'fontStyle') && !FONT_STYLES.includes(entry.fontStyle))) {
                bad(where, 'has a value that is not allowed');
                continue;
            }
            for (const part of Object.keys(entry)) if (part !== 'color' && part !== 'fontStyle') unknown(`${where}.${shown(part)}`);
            out.syntax[key] = { color: entry.color, ...(entry.fontStyle ? { fontStyle: entry.fontStyle } : {}) };
        }
    }

    /** [what, contrast] of text the theme's own colours leave unreadable. */
    function unreadable({ type, colors, editor }) {
        const page = type === 'light' ? [255, 255, 255, 1] : [0, 0, 0, 1];
        const solid = (...layers) => layers.filter(Boolean).reduceRight((below, color) => over(channels(color), below), page);
        const base = colors.bgOceanDark || colors.bgBase || colors.editorBg;
        const panel = solid(colors.bgPanel, colors.editorBg, base);
        const code = solid(editor.background, colors.editorBg, base);
        const pairs = [
            ['colors.textPrimary', colors.textPrimary, panel],
            ['colors.textSecondary', colors.textSecondary, panel],
            ['editor.foreground', editor.foreground, code],
            ['colors.btnPrimaryText', colors.btnPrimaryText || colors.buttonTextOnAccent,
                solid(colors.btnPrimaryBg || colors.accent, colors.editorBg, base)],
        ];
        return pairs.filter(([, color]) => color)
            .map(([where, color, back]) => [where, contrast(over(channels(color), back), back)])
            .filter(([, ratio]) => ratio < MIN_CONTRAST);
    }

    /** What is wrong between a checked theme and the pictures that came with it. */
    function checkPictures(theme, has) {
        const problems = [];
        for (const key of BACKGROUNDS) {
            const named = theme.colors[key] === IMAGES[key].file;
            if (named && !has(key)) problems.push(`the picture of ${key} is missing`);
            if (!named && has(key)) problems.push(`the picture of ${key} is not used`);
        }
        const needsThumb = theme.colors.appBackground === IMAGES.appBackground.file;
        if (needsThumb && !has('thumb')) problems.push('the small picture is missing');
        if (!needsThumb && has('thumb')) problems.push('the small picture is not used');
        return problems;
    }

    /**
     * Read a shared theme file.
     * @param {string|Buffer} source
     * @returns {{theme: object|null, images: Object<string, Buffer>, problems: string[]}}
     */
    function readPackage(source) {
        const fail = (...problems) => ({ theme: null, images: {}, problems });
        if (Buffer.byteLength(source) > MAX_PACKAGE_BYTES) return fail('the file is too large');
        let file;
        try { file = JSON.parse(source.toString()); } catch (_) { return fail('the file is not a Sameko theme'); }
        if (!isObject(file) || file.format !== FORMAT) return fail('the file is not a Sameko theme');
        if (file.formatVersion !== FORMAT_VERSION) return fail('the file was made with another version of Sameko Dev C++');
        const { theme, problems } = checkTheme(file.theme);
        for (const key of Object.keys(file)) {
            if (!['format', 'formatVersion', 'theme', 'images'].includes(key)) problems.push(`${shown(key)} is not allowed`);
        }
        const images = {};
        if (own(file, 'images') && !isObject(file.images)) problems.push('images has a value that is not allowed');
        for (const [kind, data] of Object.entries(isObject(file.images) ? file.images : {})) {
            if (!own(IMAGES, kind)) { problems.push(`images.${shown(kind)} is not allowed`); continue; }
            const bytes = typeof data === 'string' && data.length <= IMAGES[kind].maxBytes * 1.4 ? Buffer.from(data, 'base64') : null;
            // Decoding skips what is not base64; the same text must come back.
            if (!bytes || bytes.toString('base64') !== data) { problems.push(`images.${kind} is damaged or too large`); continue; }
            try { checkImage(bytes, kind); images[kind] = bytes; } catch (error) { problems.push(`images.${kind}: ${error.message}`); }
        }
        if (!problems.length) problems.push(...checkPictures(theme, kind => own(images, kind)));
        return problems.length ? fail(...problems) : { theme, images, problems };
    }

    /** The shared file of a theme. Throws an Error with `problems` when it would not pass the gate. */
    function writePackage(theme, images) {
        const data = Object.fromEntries(Object.entries(images).map(([kind, bytes]) => [kind, bytes.toString('base64')]));
        const text = JSON.stringify({ format: FORMAT, formatVersion: FORMAT_VERSION, theme, images: data }, null, 1);
        const checked = readPackage(text);
        if (checked.problems.length) throw Object.assign(new Error('The theme cannot be shared'), { problems: checked.problems });
        return text;
    }

    /**
     * Read the list of approved themes. An entry with anything wrong is left out, so one bad theme
     * never hides the rest.
     * @param {string|Buffer} source
     * @returns {{themes: object[], dropped: number}}
     */
    function readIndex(source) {
        if (Buffer.byteLength(source) > MAX_INDEX_BYTES) throw new Error('the list is too large');
        const file = JSON.parse(source.toString());
        if (!isObject(file) || file.format !== INDEX_FORMAT || !Array.isArray(file.themes)) throw new Error('not a theme list');
        if (file.formatVersion !== FORMAT_VERSION) throw Object.assign(new Error('newer list'), { code: 'newer' });
        const themes = [];
        const seen = new Set();
        for (const entry of file.themes.slice(0, MAX_THEMES)) {
            const clean = readIndexEntry(entry);
            if (!clean || seen.has(clean.id)) continue;
            seen.add(clean.id);
            themes.push(clean);
        }
        return { themes, dropped: file.themes.length - themes.length };
    }

    function readIndexEntry(entry) {
        if (!isObject(entry) || !isId(entry.id) || !matches(SHA256, entry.rev) || !isObject(entry.images)) return null;
        const { theme, problems } = checkTheme(entry.theme, { allowUnknown: true });
        const images = {};
        for (const [kind, limit] of Object.entries(IMAGES)) {
            if (!own(entry.images, kind)) continue;
            const { sha256, bytes } = entry.images[kind] || {};
            if (!matches(SHA256, sha256) || !Number.isInteger(bytes) || bytes < 1 || bytes > limit.maxBytes) return null;
            images[kind] = { sha256, bytes };
        }
        if (problems.length || checkPictures(theme, kind => own(images, kind)).length) return null;
        const added = matches(/^\d{4}-\d{2}-\d{2}$/, entry.added) ? entry.added : '';
        return { id: entry.id, rev: entry.rev, added, theme, images };
    }

    return { checkTheme, checkImage, checkPictures, readPackage, writePackage, readIndex };
}

/** A name from the input, made safe to show. */
function shown(key) {
    const text = String(key).replace(/[^\w.-]/g, '?');
    return text.length > 40 ? text.slice(0, 40) + '…' : text;
}

module.exports = {
    FORMAT, INDEX_FORMAT, FORMAT_VERSION, IMAGES, BACKGROUNDS, COMPONENT_STYLES, TEXT, MAX_TAGS, MIN_CONTRAST,
    MAX_PACKAGE_BYTES, MAX_INDEX_BYTES,
    createThemePackage, checkImage, plainWebp, slugOf, isId, isColor,
};
