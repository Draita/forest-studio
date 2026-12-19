/* legacy.weather - features/weather.js + gen/weather.js (snow blown off crowns, ground drift). Settings live in S.snowfall (blow, drift, gust); the snowfall section itself comes from legacy.snowfall. */
import { featureNode } from '../../lib/featureNode.js';
import { bool, num } from '../../core/define.js';
import { WORLD_DEFAULTS } from '../../migrate.js';

const D = WORLD_DEFAULTS.snowfall;

export default featureNode({ id: 'legacy.weather', title: 'Light weather (legacy)', key: 'weather', params: { blow: bool(D.blow), drift: bool(D.drift), gust: num(D.gust, { min: 0, max: 1 }) } });
