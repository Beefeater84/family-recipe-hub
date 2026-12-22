import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveLink, UnsupportedLinkError } from '../src/extract/link.ts';
import { mockFetch, redirect } from './helpers.ts';

const ID = '-NhS-Q5lUl4';

test('YouTube links of every kind lead to the same video', async () => {
  for (const url of [`https://youtube.com/shorts/${ID}?is=abc`, `https://youtu.be/${ID}?is=abc`, ` https://www.youtube.com/watch?app=desktop&v=${ID}&t=5s `,
    `https://m.youtube.com/watch?v=${ID}`, `https://www.youtube.com/live/${ID}`]) {
    const link = await resolveLink(url);
    assert.equal(link.id, ID, url);
    assert.equal(link.canonical, `https://www.youtube.com/watch?v=${ID}`);
  }
});

test('a short TikTok link is followed to the full address', async t => {
  mockFetch(t, () => redirect('https://www.tiktok.com/@cook/video/7301?_r=1'));
  const link = await resolveLink('https://vm.tiktok.com/ZN8VNYGpA/');
  assert.deepEqual(link, { platform: 'tiktok', id: '7301', canonical: 'https://www.tiktok.com/@cook/video/7301', target: 'https://www.tiktok.com/@cook/video/7301' });
});

test('a full TikTok link needs no request', async t => {
  const calls = mockFetch(t, () => { throw new Error('unexpected'); });
  assert.equal((await resolveLink('https://www.tiktok.com/@cook/video/7301?x=1')).id, '7301');
  assert.equal(calls.length, 0);
});

test('a redirect away from TikTok is not followed', async t => {
  const calls = mockFetch(t, () => redirect('http://169.254.169.254/latest'));
  await assert.rejects(resolveLink('https://vm.tiktok.com/x/'), UnsupportedLinkError);
  assert.equal(calls.length, 1);
});

test('endless redirects stop', async t => {
  mockFetch(t, () => redirect('https://vm.tiktok.com/again/'));
  await assert.rejects(resolveLink('https://vm.tiktok.com/x/'), UnsupportedLinkError);
});

test('other links are refused', async () => {
  for (const url of ['', 'recipe', 'ftp://youtu.be/x', 'https://example.com/a', 'https://youtube.com/@channel', 'https://youtu.be/short', 'https://eviltiktok.com/@a/video/1', 'https://youtube.com.evil.com/watch?v=' + ID])
    await assert.rejects(resolveLink(url), UnsupportedLinkError, url);
});
