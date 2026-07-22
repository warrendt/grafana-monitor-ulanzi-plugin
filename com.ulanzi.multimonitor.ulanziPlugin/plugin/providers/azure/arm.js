import { getJson, trimUrl, bearer } from '../http.js';
import { ARM_RESOURCE } from './cli.js';

const ARM = trimUrl(ARM_RESOURCE);

// ARM provider paths + verified stable api-versions per resource type.
const RESOURCE_TYPES = {
  vm: { provider: 'Microsoft.Compute/virtualMachines', apiVersion: '2024-11-01', noun: 'VM' },
  aci: { provider: 'Microsoft.ContainerInstance/containerGroups', apiVersion: '2023-05-01', noun: 'container group' },
  containerapp: { provider: 'Microsoft.App/containerApps', apiVersion: '2025-07-01', noun: 'container app' },
};

export const resourceNoun = (type) => RESOURCE_TYPES[type]?.noun || 'resource';

// Pure: flatten an ARM list response into {id, name, location, status}.
export const normalizeResources = (body) =>
  (body?.value || [])
    .filter((r) => r && r.id)
    .map((r) => ({
      id: r.id,
      name: r.name || r.id.split('/').pop(),
      location: r.location || '',
      status: r.properties?.provisioningState || r.properties?.instanceView?.state || '',
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

// List resources of a given type in a subscription, following nextLink paging.
export const listResources = async (token, subscriptionId, type) => {
  const def = RESOURCE_TYPES[type];
  if (!def || !subscriptionId) return [];
  const headers = { Authorization: bearer(token) };
  let url = `${ARM}/subscriptions/${encodeURIComponent(subscriptionId)}/providers/${def.provider}?api-version=${def.apiVersion}`;
  const out = [];
  // Guard against pathological paging.
  for (let page = 0; url && page < 20; page += 1) {
    const body = await getJson(url, { headers });
    out.push(...normalizeResources(body));
    url = body?.nextLink || null;
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
};
