/*
 * params.js - extra parameter helpers for nodes whose settings are not a number, enum, bool or colour (pure).
 *   text(def)   a string setting such as the base64 masks of S.terrain.sculpt / water / frozen   (widget 'text')
 *   path(def)   a list of [x, z] points such as S.terrain.riverPath                               (widget 'draw')
 * Same descriptor shape as the helpers of core/define.js, so defineNode() accepts them as parameters.
 */
export const text = (def = '') => ({ param: true, type: 'String', widget: 'text', default: def, socketable: false });
export const path = (def = []) => ({ param: true, type: 'Path', widget: 'draw', default: def, socketable: false });
