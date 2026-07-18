import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

interface TaskGroup {
  projectId: string;
  count: number;
  ids: string[];
}

interface ProjectGroup {
  departmentId: string;
  count: number;
  ids: string[];
}

@Injectable()
export class NotificationBatchService implements OnModuleInit {
  private readonly logger = new Logger(NotificationBatchService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly scheduler: SchedulerRegistry,
  ) {}

  onModuleInit(): void {
    const minutes = this.config.get<number>('NOTIFICATION_BATCH_INTERVAL_MINUTES', 5);
    const interval = setInterval(() => {
      this.flush().catch((err) => this.logger.error('Batch flush failed', err));
    }, minutes * 60_000);
    this.scheduler.addInterval('notification-batch-flush', interval);
  }

  // Groups unprocessed activity into two shapes: task edits roll up per
  // project, project edits roll up per department. array_agg gives us the
  // exact row ids to mark processed, so events written mid-run aren't
  // swept up by a later, unrelated batch.
  async flush(): Promise<void> {
    await Promise.all([this.flushTaskActivity(), this.flushProjectActivity()]);
  }

  private async flushTaskActivity(): Promise<void> {
    const groups = await this.prisma.$queryRaw<TaskGroup[]>`
      SELECT "projectId", COUNT(*)::int AS count, array_agg(id) AS ids
      FROM "ActivityEvent"
      WHERE "resourceType" = 'TASK' AND "processedAt" IS NULL AND "projectId" IS NOT NULL
      GROUP BY "projectId"
    `;

    for (const group of groups) {
      const project = await this.prisma.project.findUnique({
        where: { id: group.projectId },
        select: { name: true, departmentId: true },
      });
      if (!project) {
        await this.markProcessed(group.ids);
        continue;
      }

      const message = `${group.count} task${group.count === 1 ? '' : 's'} updated in ${project.name}`;
      await this.notifyDepartment(project.departmentId, message, {
        projectId: group.projectId,
        count: group.count,
      });
      await this.markProcessed(group.ids);
      this.logger.log(message);
    }
  }

  private async flushProjectActivity(): Promise<void> {
    const groups = await this.prisma.$queryRaw<ProjectGroup[]>`
      SELECT "departmentId", COUNT(*)::int AS count, array_agg(id) AS ids
      FROM "ActivityEvent"
      WHERE "resourceType" = 'PROJECT' AND "processedAt" IS NULL AND "departmentId" IS NOT NULL
      GROUP BY "departmentId"
    `;

    for (const group of groups) {
      const department = await this.prisma.department.findUnique({
        where: { id: group.departmentId },
        select: { name: true },
      });
      if (!department) {
        await this.markProcessed(group.ids);
        continue;
      }

      const message = `${group.count} project${group.count === 1 ? '' : 's'} updated in ${department.name}`;
      await this.notifyDepartment(group.departmentId, message, {
        departmentId: group.departmentId,
        count: group.count,
      });
      await this.markProcessed(group.ids);
      this.logger.log(message);
    }
  }

  // Recipients are every admin plus every manager assigned to the
  // department - one query, no per-user lookups.
  private async notifyDepartment(departmentId: string, message: string, meta: Prisma.InputJsonValue) {
    const recipients = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT DISTINCT u.id
      FROM "User" u
      LEFT JOIN "DepartmentManager" dm ON dm."userId" = u.id AND dm."departmentId" = ${departmentId}
      WHERE u.role = 'ADMIN' OR dm.id IS NOT NULL
    `;

    if (recipients.length === 0) return;

    await this.prisma.notification.createMany({
      data: recipients.map((r) => ({ userId: r.id, message, meta })),
    });
  }

  private async markProcessed(ids: string[]): Promise<void> {
    await this.prisma.activityEvent.updateMany({
      where: { id: { in: ids } },
      data: { processedAt: new Date() },
    });
  }
}
