export const ACTIVITY_LOGGED_EVENT = 'activity.logged';

export interface ActivityLoggedEvent {
  resourceType: 'TASK' | 'PROJECT';
  resourceId: string;
  action: 'CREATED' | 'UPDATED' | 'DELETED';
  actorId: string;
  projectId?: string;
  departmentId?: string;
}
