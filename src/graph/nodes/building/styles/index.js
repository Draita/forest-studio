/* styles/index - every building style by id (historic six + the modern three). Plain data, no run(), so the node registry ignores this file. */
import halfTimber from './halfTimber.js';
import plasterTown from './plasterTown.js';
import stoneHall from './stoneHall.js';
import church from './church.js';
import cottage from './cottage.js';
import barn from './barn.js';
import concreteBlock from './concreteBlock.js';
import curtainWall from './curtainWall.js';
import brickApartment from './brickApartment.js';

export const STYLES = { halfTimber, plasterTown, stoneHall, church, cottage, barn, concreteBlock, curtainWall, brickApartment };
export const STYLE_IDS = Object.keys(STYLES);
export const styleOf = id => STYLES[id] || plasterTown;
