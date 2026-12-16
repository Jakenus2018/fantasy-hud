// Provider registry. Each cruise line has its own provider module; to add a line,
// write a CruiseLineProvider subclass for it and list it here.
import { RoyalCaribbeanProvider } from './RoyalCaribbeanProvider.js';
import { CelebrityCruisesProvider } from './CelebrityCruisesProvider.js';

const CLASSES = [RoyalCaribbeanProvider, CelebrityCruisesProvider];
let instances = [];

export function registerProviders() {
  instances = CLASSES.map(C => new C().register());
  return instances;
}
export const providers = () => instances;
export const providerForLine = lineId => instances.find(p => p.lineId === lineId) || null;
export const providerByKey = key => instances.find(p => p.providerKey === key) || null;
