// Reading an account's own page: follower counts as shown, and how recently it posted.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { activity, instagramPreview, linkedinPage, linkPageLinks, linkTo, postedFromId, profileAddress, profileBio, shownNumber, socialAccounts, tiktokProfile, youtubeFeed, youtubeSubscribers } from '../src/research/profiles.ts';

test('a shown count keeps whether it was rounded', () => {
  assert.deepEqual(shownNumber('2,608'), { value: 2608, exact: true });
  assert.deepEqual(shownNumber('520K'), { value: 520_000, exact: false });
  assert.deepEqual(shownNumber('2.37K'), { value: 2370, exact: false });
  assert.deepEqual(shownNumber('1.2M'), { value: 1_200_000, exact: false });
  assert.deepEqual(shownNumber('2.37 thousand'), { value: 2370, exact: false });
  assert.equal(shownNumber('lots'), null);
});

test('TikTok: the exact count when the page has it, nothing for a handle that is someone else', () => {
  const page = '"uniqueId":"onyxcoffeelab","nickname":"Onyx Coffee Lab","x":1,"stats":{"followerCount":26900,"followingCount":125,"heart":380200,"videoCount":465},"statsV2":{"followerCount":"26918","followingCount":"125","heart":"380157","videoCount":"465"}';
  assert.deepEqual(tiktokProfile(page, 'onyxcoffeelab'), { name: 'Onyx Coffee Lab', followers: 26918, exact: true, posts: 465 });
  assert.deepEqual(tiktokProfile(page.replace(/,"statsV2".*$/, ''), 'OnyxCoffeeLab'), { name: 'Onyx Coffee Lab', followers: 26900, exact: false, posts: 465 });
  assert.equal(tiktokProfile(page, 'someoneelse'), null);
});

test('Instagram: the link preview gives rounded counts and the real handle', () => {
  const page = '<meta property="og:description" content="520K Followers, 831 Following, 2,608 Posts - See Instagram photos and videos from Blue Bottle Coffee (&#064;bluebottle)" />';
  assert.deepEqual(instagramPreview(page), { followersShown: '520K', followers: { value: 520_000, exact: false }, posts: 2608, name: 'Blue Bottle Coffee', handle: 'bluebottle' });
  assert.equal(instagramPreview('<meta property="og:description" content="Create an account or log in to Instagram" />'), null);
});

test('YouTube: the About page count, and the feed newest first with dates and views', () => {
  assert.deepEqual(youtubeSubscribers('"subscriberCountText":"225K subscribers","viewCountText":"1M views"'), { shown: '225K', value: 225_000, exact: false });
  // A featured channel's count on the home page is an object, not the About page's plain words.
  assert.equal(youtubeSubscribers('"subscriberCountText":{"simpleText":"343K subscribers"}'), null);
  const entry = (id: string, at: string, views: number) => `<entry><title>Clip ${id}</title><link rel="alternate" href="https://www.youtube.com/shorts/${id}"/><published>${at}</published><media:statistics views="${views}"/></entry>`;
  const feed = youtubeFeed(`<feed><published>2018-01-01T00:00:00+00:00</published>${entry('aaaaaaaaaaa', '2026-10-01T10:00:00+00:00', 40)}${entry('bbbbbbbbbbb', '2026-12-03T07:10:42+00:00', 39)}</feed>`);
  assert.deepEqual(feed.map((p) => [p.url.slice(-11), p.postedAt, p.views]), [['bbbbbbbbbbb', '2026-12-03T07:10:42.000Z', 39], ['aaaaaaaaaaa', '2026-10-01T10:00:00.000Z', 40]]);
});

test('LinkedIn: the public page gives the count on its post cards and dates its own posts from their ids', () => {
  const card = (slug: string, id: string) => `<a href="https://www.linkedin.com/posts/${slug}_rope-care-activity-${id}-AbCd">post</a><span>4,075 followers</span>`;
  const page = `<meta property="og:title" content="Yale Cordage | LinkedIn" />${card('yale-cordage', '7521251938823380992')}<a href="/posts/yale-cordage_show-activity-7533957505396195329-hC2y">post</a>
    ${card('yale-cordage', '7533957505396195329')}${card('someone-else', '7534404660082917376')}<span>948 followers</span>`;
  const read = linkedinPage(page, 'yale-cordage')!;
  assert.equal(read.name, 'Yale Cordage');
  assert.equal(read.followers, 4075);
  assert.deepEqual(read.posts.map((p) => [p.url, p.postedAt]), [
    ['https://www.linkedin.com/posts/yale-cordage_show-activity-7533957505396195329-hC2y', '2026-12-02T18:17:23.448Z'],
    ['https://www.linkedin.com/posts/yale-cordage_rope-care-activity-7521251938823380992-AbCd', '2026-10-28T16:50:00.319Z'],
  ]);
  assert.equal(linkedinPage('<html>Sign in to LinkedIn</html>', 'yale-cordage'), null);
});

test('posting rate is counted from dated posts up to today, and says what it counted', () => {
  const today = new Date('2026-12-05T00:00:00Z');
  const posts = ['2026-11-21T00:00:00Z', '2026-11-28T00:00:00Z', null, '2026-12-04T00:00:00Z'].map((postedAt) => ({ url: 'u', title: '', postedAt, views: null }));
  assert.deepEqual(activity(posts, 'TikTok profile', today), { lastPostAt: '2026-12-04T00:00:00Z', perWeek: 1.5, basis: '3 posts, Nov 21, 2026 to Dec 4, 2026, on their TikTok profile' });
  assert.deepEqual(activity([], 'TikTok profile', today), { lastPostAt: null, perWeek: null, basis: '' });
});

test('only an account’s own page can be checked', () => {
  assert.deepEqual(profileAddress(new URL('https://www.tiktok.com/@onyxcoffeelab')), { platform: 'tiktok', handle: 'onyxcoffeelab' });
  assert.deepEqual(profileAddress(new URL('https://www.youtube.com/@Ravenox/shorts')), { platform: 'youtube', handle: 'Ravenox' });
  assert.deepEqual(profileAddress(new URL('https://www.youtube.com/channel/UCS3Zh3MkVKCWEQg1WM5NrlA')), { platform: 'youtube', handle: 'channel/UCS3Zh3MkVKCWEQg1WM5NrlA' });
  assert.deepEqual(profileAddress(new URL('https://www.instagram.com/bluebottle/')), { platform: 'instagram', handle: 'bluebottle' });
  assert.deepEqual(profileAddress(new URL('https://www.linkedin.com/company/samson-rope')), { platform: 'linkedin', handle: 'company/samson-rope' });
  for (const bad of ['https://www.instagram.com/p/abc/', 'https://www.youtube.com/watch?v=abc', 'https://www.linkedin.com/company/', 'https://example.com/about']) {
    assert.throws(() => profileAddress(new URL(bad)), /account’s own page/, bad);
  }
});

test('a site’s accounts are its profile links, not posts or share buttons', () => {
  const page = `<a href="https://www.instagram.com/onyxcoffeelab/">IG</a><a href="https://instagram.com/p/abc123/">post</a>
    <a href="https://www.tiktok.com/@onyxcoffeelab?lang=en">TT</a><a href="https://www.facebook.com/sharer/sharer.php?u=x">share</a>
    <a href="https://twitter.com/intent/tweet?text=x">tweet</a><a href="https://twitter.com/OnyxCoffeeLab">X</a>
    <a href="https://www.youtube.com/watch?v=abc">video</a><a href="https://youtube.com/@OnyxCoffeeLab/videos">YT</a>
    <script type="application/ld+json">{"sameAs":["https:\\/\\/www.linkedin.com\\/company\\/onyx-coffee-lab\\/about"]}</script>
    <a href="https://www.instagram.com/OnyxCoffeeLab">again</a>`;
  assert.deepEqual(socialAccounts(page), [
    { platform: 'instagram', url: 'https://www.instagram.com/onyxcoffeelab' },
    { platform: 'tiktok', url: 'https://www.tiktok.com/@onyxcoffeelab' },
    { platform: 'x', url: 'https://www.x.com/OnyxCoffeeLab' },
    { platform: 'youtube', url: 'https://www.youtube.com/@OnyxCoffeeLab' },
    { platform: 'linkedin', url: 'https://www.linkedin.com/company/onyx-coffee-lab' },
  ]);
});

test('an account’s bio and links, from its own page on each platform', () => {
  const tiktok = '"uniqueId":"someoneelse","signature":"not them","bioLink":{"link":"https:\\u002F\\u002Fwrong.com"}},"x":{"uniqueId":"little.bit.bakery","nickname":"Little Bit","signature":"porch bakery in frisco!\\npreorder below","bioLink":{"link":"https:\\u002F\\u002Flinktr.ee\\u002Flittlebitbakery","risk":0}';
  assert.deepEqual(profileBio('tiktok', tiktok, 'little.bit.bakery'), { bio: 'porch bakery in frisco!\npreorder below', links: ['https://linktr.ee/littlebitbakery'] });
  const youtube = '"channelMetadataRenderer":{"title":"Madara’s Bakehouse","description":"Sourdough, one loaf at a time."}'
    + '"channelExternalLinkViewModel":{"title":{"content":"Instagram"},"link":{"content":"instagram.com/madara_farms"}}';
  assert.deepEqual(profileBio('youtube', youtube), { bio: 'Sourdough, one loaf at a time.', links: ['https://instagram.com/madara_farms'] });
  const linkedin = '<meta name="description" content="Samson Rope | 10,180 followers on LinkedIn. The Strongest Name in Rope &amp; more">{"sameAs":"http://www.samsonrope.com"}';
  assert.deepEqual(profileBio('linkedin', linkedin), { bio: 'The Strongest Name in Rope & more', links: ['http://www.samsonrope.com'] });
  assert.deepEqual(profileBio('instagram', '<html>'), { bio: '', links: [] });
});

test('a link-in-bio page gives the addresses it lists, not its own', () => {
  const page = '<a href="https://linktr.ee/s/about">x</a><a href="https://littlebitbakery.com/">site</a>{"url":"https:\\u002F\\u002Fwww.instagram.com\\u002Flittlebit.bakery"}<a href="https://littlebitbakery.com/">again</a>';
  assert.deepEqual(linkPageLinks(page, 'linktr.ee'), ['https://littlebitbakery.com/', 'https://www.instagram.com/littlebit.bakery']);
});

test('an account links to a business by its website, or by an account the website links to', () => {
  assert.equal(linkTo(['https://littlebitbakery.com'], ['https://linktr.ee/x', 'https://shop.littlebitbakery.com/order'], ''), 'https://shop.littlebitbakery.com/order');
  assert.equal(linkTo(['https://www.sourdoebaking.com/'], [], 'Preorders at sourdoebaking.com every week'), 'sourdoebaking.com');
  assert.equal(linkTo(['https://madarafarms.com', 'https://www.instagram.com/Madara_Farms/'], ['https://instagram.com/madara_farms'], ''), 'https://instagram.com/madara_farms');
  // Another account on the same platform is not theirs, and a platform is not a website.
  assert.equal(linkTo(['https://www.instagram.com/madara_farms'], ['https://instagram.com/someone_else'], ''), '');
  assert.equal(linkTo(['https://instagram.com'], ['https://instagram.com/someone_else'], ''), '');
  assert.equal(linkTo(['https://littlebitbakery.com'], ['https://otherbakery.com'], 'we love bread'), '');
});

test('a TikTok or LinkedIn post is dated from its id when nothing else dates it', () => {
  assert.equal(postedFromId('https://www.tiktok.com/@themorningcrumbs/video/7693602423222340878'), '2026-10-06T17:06:44.000Z');
  assert.equal(postedFromId('https://www.linkedin.com/posts/yale-cordage_x-activity-7521251938823380992-AbCd'), '2026-10-28T16:50:00.319Z');
  assert.equal(postedFromId('https://www.youtube.com/shorts/abcdefghijk'), null);
  assert.equal(postedFromId('https://www.tiktok.com/@x/video/12345678901234567'), null);
});
