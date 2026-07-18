import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { PrismaService } from '../prisma/prisma.service';
import { ACTIVITY_LOGGED_EVENT, ActivityLoggedEvent } from './activity-logged.event';

@Injectable()
export class ActivityEventsListener {
  constructor(private readonly prisma: PrismaService) {}

  // EventEmitter2#emit() doesn't await listeners, so the request that
  // triggered this returns before the insert below even runs - the inbox
  // write is fully decoupled from the request/response cycle.
  @OnEvent(ACTIVITY_LOGGED_EVENT)
  async handle(event: ActivityLoggedEvent): Promise<void> {
    await this.prisma.activityEvent.create({
      data: {
        resourceType: event.resourceType,
        resourceId: event.resourceId,
        projectId: event.projectId,
        departmentId: event.departmentId,
        action: event.action,
        actorId: event.actorId,
      },
    });
  }
}
