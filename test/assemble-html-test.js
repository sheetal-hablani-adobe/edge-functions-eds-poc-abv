import assert from 'assert';
import {
  toOriginPath, isPagePath, prefixRootUrls, injectFragments, mergeSurrogateKeys, newestLastModified,
} from '../src/lib/assemble-html.js';

describe('assemble-html helpers', function () {
  describe('toOriginPath', function () {
    it('maps the prefix to the origin path', function () {
      assert.equal(toOriginPath('/assembled'), '/');
      assert.equal(toOriginPath('/assembled/'), '/');
      assert.equal(toOriginPath('/assembled/edge-demo'), '/edge-demo');
      assert.equal(toOriginPath('/assembled/scripts/aem.js'), '/scripts/aem.js');
    });
    it('returns null outside the prefix', function () {
      assert.equal(toOriginPath('/weather'), null);
      assert.equal(toOriginPath('/assembledx'), null);
    });
  });

  describe('isPagePath', function () {
    it('treats pages as pages', function () {
      ['/', '/edge-demo', '/us/en.html', '/magazine/'].forEach((p) => assert.equal(isPagePath(p), true, p));
    });
    it('treats assets and fragments as pass-through', function () {
      ['/scripts/aem.js', '/styles/styles.css', '/media_123.jpeg', '/nav.plain.html'].forEach((p) => assert.equal(isPagePath(p), false, p));
    });
  });

  describe('prefixRootUrls', function () {
    it('prefixes root-relative src and href only', function () {
      const html = '<script src="/scripts/aem.js"></script><a href="/us/en">x</a><img src="./media_1.png"><a href="https://a.b/c">y</a><link href="//cdn.x/y.css">';
      const out = prefixRootUrls(html);
      assert.ok(out.includes('src="/assembled/scripts/aem.js"'));
      assert.ok(out.includes('href="/assembled/us/en"'));
      assert.ok(out.includes('src="./media_1.png"'));
      assert.ok(out.includes('href="https://a.b/c"'));
      assert.ok(out.includes('href="//cdn.x/y.css"'));
    });
  });

  describe('injectFragments', function () {
    it('puts nav and footer into templates', function () {
      const out = injectFragments('<body><header></header><main></main><footer></footer></body>', { nav: '<div>N</div>', footer: '<div>F $& $1</div>' });
      assert.ok(out.includes('<header><template data-edge-fragment="nav"><div>N</div></template></header>'));
      assert.ok(out.includes('<footer><template data-edge-fragment="footer"><div>F $& $1</div></template></footer>'));
    });
    it('leaves the page alone when a fragment is missing', function () {
      const html = '<header></header><footer></footer>';
      assert.equal(injectFragments(html, {}), html);
    });
  });

  describe('mergeSurrogateKeys', function () {
    it('merges and de-duplicates keys', function () {
      assert.equal(mergeSurrogateKeys(['a b', null, 'b c'], ['assembled']), 'a b c assembled');
    });
  });

  describe('newestLastModified', function () {
    it('returns the newest valid date', function () {
      assert.equal(
        newestLastModified(['Wed, 11 Nov 2026 10:10:27 GMT', 'bad', null, 'Thu, 12 Nov 2026 08:00:00 GMT']),
        'Thu, 12 Nov 2026 08:00:00 GMT',
      );
    });
    it('returns null when nothing is valid', function () {
      assert.equal(newestLastModified(['x', undefined]), null);
    });
  });
});
