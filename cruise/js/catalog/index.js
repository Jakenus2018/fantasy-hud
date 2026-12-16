// Every supported cruise line. To add one (Carnival, Norwegian, MSC, Princess,
// ...): write its catalog module next to these, add it here, and register its
// provider in providers/index.js. Nothing else in the app names a cruise line.
import * as royalCaribbean from './royal-caribbean.js';
import * as celebrity from './celebrity.js';

export const LINE_MODULES = [royalCaribbean, celebrity];
export const moduleFor = code => LINE_MODULES.find(m => m.LINE.code === code) || null;
