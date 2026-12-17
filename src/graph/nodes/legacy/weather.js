/* legacy.weather - features/weather.js + gen/weather.js (snow blown off crowns, ground drift). Settings live in S.snowfall (blow, drift, gust); the snowfall section itself comes from legacy.snowfall. */
import { featureNode } from '../../lib/featureNode.js';
import { bool, num } from '../../core/define.js';

export default featureNode({ id: 'legacy.weather', title: 'Light weather (legacy)', key: 'weather', params: { blow: bool(false), drift: bool(false), gust: num(0.5, { min: 0, max: 1 }) } });
