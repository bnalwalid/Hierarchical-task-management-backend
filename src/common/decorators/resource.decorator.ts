import { SetMetadata } from '@nestjs/common';

export type ResourceType = 'department' | 'project' | 'task';

export interface ResourceMeta {
  type: ResourceType;
  param: string;
}

export const RESOURCE_KEY = 'resource';

// Marks a route as requiring hierarchy-aware access resolution. `param` is
// the route param holding the resource id (defaults to "id"). Admins skip
// the check entirely in HierarchyGuard; everyone else gets resolved against
// the DB via AccessControlService.
export const Resource = (type: ResourceType, param = 'id') =>
  SetMetadata(RESOURCE_KEY, { type, param } as ResourceMeta);
