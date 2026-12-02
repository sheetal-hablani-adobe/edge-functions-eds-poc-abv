import assert from 'assert';
import {
  stripPrefix, searchWithoutIp, roundCoords, weatherText, injectWeather,
} from '../src/lib/weather-html.js';

describe('weather-html helpers', function () {
  it('stripPrefix maps /assembled-weather paths and ignores others', function () {
    assert.equal(stripPrefix('/assembled-weather'), '/');
    assert.equal(stripPrefix('/assembled-weather/edge-demo'), '/edge-demo');
    assert.equal(stripPrefix('/assembled/edge-demo'), null);
    assert.equal(stripPrefix('/weather'), null);
  });

  it('searchWithoutIp drops only the ip parameter', function () {
    assert.equal(searchWithoutIp(new URLSearchParams('ip=1.2.3.4')), '');
    assert.equal(searchWithoutIp(new URLSearchParams('ip=1.2.3.4&v=2')), '?v=2');
  });

  it('roundCoords rounds to one decimal', function () {
    assert.deepEqual(roundCoords(28.5355, 77.391), [28.5, 77.4]);
  });

  it('weatherText builds the line, with a fallback', function () {
    assert.equal(weatherText({ city: 'ghaziabad', temperature: 24 }), 'Local weather from the edge: Ghaziabad · 24°C (weather data by Open-Meteo.com)');
    assert.equal(weatherText({ city: null, temperature: null }), 'Local weather for your location is not available right now.');
  });

  it('injectWeather adds an escaped first section to main', function () {
    const out = injectWeather('<body><main class="x"><div>A</div></main></body>', 'a <b> & c');
    assert.equal(out, '<body><main class="x"><div><p>a &lt;b&gt; &amp; c</p></div><div>A</div></main></body>');
  });
});
