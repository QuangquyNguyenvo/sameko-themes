'use strict';

/**
 * Turns a sent-in theme file into a theme folder, or into an answer that says what is wrong.
 *
 *   node tools/submission.js                 in the workflow: reads the issue that started it
 *   node tools/submission.js <file.json>     by hand: adds a theme of our own
 *
 * The issue and the file are written by strangers. They are only ever data here: the file goes
 * through the gate, and what is written, answered or put in a branch name comes out of it.
 */

const fs = require('fs');
const path = require('path');
const { packages, gate, readTheme, themeIds, writeTheme } = require('./lib');

const THEMES = path.join(__dirname, '..', 'themes');
// Where GitHub puts a file dropped into an issue. Nothing else is ever downloaded.
const ATTACHMENT = /https:\/\/github\.com\/user-attachments\/files\/\d{1,20}\/[\w.-]{1,200}\.json(?![\w./-])/g;

/** The answer to a theme that did not pass. The problems are the gate's own words. */
const refusal = (problems) => `Thank you for the theme! It cannot be added yet:

${problems.map(problem => `- ${problem}`).join('\n')}

Share it again from the app, then edit this issue and put the new file in.
`;

/** The file, or null when it is larger than any theme. */
async function download(url) {
    const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const parts = [];
    let size = 0;
    for await (const part of response.body) {
        size += part.length;
        if (size > packages.MAX_PACKAGE_BYTES) return null;
        parts.push(part);
    }
    return Buffer.concat(parts);
}

/**
 * @param {{number: number, body: string, user: {id: number, login: string}}} issue
 * @returns {Promise<{id?: string, problems: string[]}>}
 */
async function readSubmission(issue, { dir = THEMES, today = new Date().toISOString().slice(0, 10), get = download } = {}) {
    const links = [...new Set(String(issue.body || '').match(ATTACHMENT) || [])];
    if (links.length !== 1) return { problems: [links.length ? 'there is more than one file; send one theme in each issue' : 'the theme file is missing; drop the .sameko-theme.json file into the form'] };
    let text;
    try { text = await get(links[0]); } catch (_) { return { problems: ['the file could not be downloaded; put it in again'] }; }
    if (!text) return { problems: ['the file is too large'] };
    const { theme, images, problems } = gate.readPackage(text);
    if (problems.length) return { problems };

    // A name without Latin letters has no folder name of its own.
    const id = packages.slugOf(theme.name) || `theme-${Number(issue.number)}`;
    const submitter = { id: Number(issue.user.id), login: String(issue.user.login).replace(/[^\w-]/g, '') };
    let added = today;
    if (themeIds(dir).includes(id)) {
        const { source } = readTheme(dir, id);
        if (source?.submitter?.id !== submitter.id) return { problems: ['there is already a theme with this name; give yours another one'] };
        added = source.added;
    }
    writeTheme(dir, id, { theme, images, source: { submitter, issue: Number(issue.number), added } });
    return { id, problems: [] };
}

const CAPTIONS = { appBackground: 'The background', editorBackground: 'The picture behind the code', thumb: 'The small picture in the app\'s list' };

/**
 * What the person who approves reads: the theme's texts and every picture that would be published.
 * The texts stand in `code`, where GitHub makes no links ("fixes GH-1"). The workflow puts the commit
 * into the addresses: under the branch's name GitHub shows an older picture for some minutes.
 */
function reviewText(id, issue, repository, dir = THEMES) {
    const { theme, images } = readTheme(dir, id);
    const picture = (file, width = 640) => `<img src="https://github.com/${repository}/raw/{commit}/themes/${id}/${file}" width="${width}" alt="">`;
    return [
        `Sent in #${issue.number}. Fixes #${issue.number}`, '',
        `\`${theme.name}\` by \`${theme.author}\`${theme.description ? `: \`${theme.description}\`` : ''}`, '',
        `Tags: ${theme.tags.join(', ')}`, '',
        picture('preview.svg'),
        ...Object.keys(images).flatMap(kind => ['', `${CAPTIONS[kind]}:`, '', picture(packages.IMAGES[kind].file, kind === 'thumb' ? 320 : 640)]), '',
        'The file holds only colours and still pictures. What a person has to judge:', '',
        '- [ ] Every picture is fine for all ages, and the source given in the issue allows sharing it',
        '- [ ] The small picture shows the same as the background',
        '- [ ] Name and author do not pretend to be someone else',
        '- [ ] It looks good and is easy to read, and the tags fit it', '',
        'Merging this publishes the theme. Closing it refuses it.', '',
    ].join('\n');
}

async function main() {
    const file = process.argv[2];
    const env = process.env;
    if (file) {
        const { theme, images, problems } = gate.readPackage(fs.readFileSync(file));
        if (problems.length) throw new Error(problems.join('\n'));
        const id = packages.slugOf(theme.name);
        writeTheme(THEMES, id, { theme, images, source: { submitter: null, added: new Date().toISOString().slice(0, 10) } });
        console.log(`themes/${id}`);
        return;
    }
    const { issue } = JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
    const result = await readSubmission(issue);
    console.log(result.problems.length ? result.problems.join('\n') : `themes/${result.id}`);
    const say = (name, text) => fs.writeFileSync(path.join(env.RUNNER_TEMP, name), text);
    if (!result.id) return say('refusal.md', refusal(result.problems));
    say('review.md', reviewText(result.id, issue, env.GITHUB_REPOSITORY));
    fs.appendFileSync(env.GITHUB_OUTPUT, `id=${result.id}\n`);
}

if (require.main === module) main().catch((error) => { console.error(error.message); process.exitCode = 1; });

module.exports = { readSubmission, reviewText, refusal };
