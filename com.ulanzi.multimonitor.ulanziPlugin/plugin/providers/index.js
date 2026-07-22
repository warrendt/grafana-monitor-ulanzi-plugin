import azure from './azure/index.js';
import grafana from './grafana/index.js';
import langfuse from './langfuse/index.js';

const PROVIDERS = { azure, grafana, langfuse };
const DEFAULT_PROVIDER = 'azure';

export const providerFor = (id) => PROVIDERS[id] || PROVIDERS[DEFAULT_PROVIDER];
export const providerIds = () => Object.keys(PROVIDERS);
