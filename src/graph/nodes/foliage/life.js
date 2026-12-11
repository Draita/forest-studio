/* foliage.life - the nature details plan (replaces legacy.life): collects the feature nodes and the S.nature amount into one life plan.
   Output `life` = { amount, reroll, a: { tr, un, pl, ri }, features: [{ key, early, ...settings }] in buildLife order (early first, then registry order) }, the same contract as before:
   sinks/ground.js and sinks/foliage.js read it (lib/legacy.js pick finds it for 'legacy.life'). An unlinked feature input counts as off. Wind plaster takes `amount` from here. */
import { defineNode, num, int } from '../../core/define.js';
import { T } from '../../core/types.js';
import { natAmounts, LIFE_ORDER } from '../../lib/legacy.js';

export default defineNode({
 id: 'foliage.life',
 title: 'Nature details',
 domain: 'foliage',
 version: 1,
 cost: 'fast',
 inputs: {
  floor: T.Any,
  tracks: T.Any,
  wells: T.Any,
  plants: T.Any,
  weather: T.Any,
  frost: T.Any,
  amount: num(1, { min: 0, max: 1 }),
  reroll: int(0, { min: 0, max: 9999 })
 },
 outputs: { life: T.Any },
 run(i) {
  const f = k => (i[k] && typeof i[k] === 'object' ? i[k] : null);
  const tr = f('tracks');
  const un = f('wells');
  const pl = f('plants');
  const fr = f('frost');
  const a = natAmounts({
   amount: i.amount,
   tracks: !!tr?.tracks,
   trackN: tr?.trackN ?? 0,
   under: !!un?.under,
   underAmt: un?.underAmt ?? 0,
   plants: !!pl?.plants,
   plantAmt: pl?.plantAmt ?? 0,
   wind: false,
   windAmt: 0,
   rime: fr ? fr.rime : 0
  });
  const features = LIFE_ORDER.map(f).filter(Boolean);
  /* wells (key 'under') has no life() builder: it is applied per tree layer by the trees sink, so it rides along as data */
  if (un) features.push(un);
  return { life: { amount: i.amount, reroll: i.reroll, a: { tr: a.tr, un: a.un, pl: a.pl, ri: a.ri }, features } };
 }
});
