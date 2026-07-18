import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { ResourceType } from '../decorators/resource.decorator';

@Injectable()
export class AccessControlService {
  constructor(private readonly prisma: PrismaService) {}

  // Single indexed query per resource type - no N+1, no loading whole
  // hierarchy chains into app memory. Admin bypass happens in the guard
  // before this is ever called.
  async canAccess(type: ResourceType, userId: string, resourceId: string): Promise<boolean> {
    switch (type) {
      case 'department':
        return this.canAccessDepartment(userId, resourceId);
      case 'project':
        return this.canAccessProject(userId, resourceId);
      case 'task':
        return this.canAccessTask(userId, resourceId);
    }
  }

  // Only managers assigned to the department (directly, via DepartmentManager)
  // may act on it. Employees have no department-level access.
  private async canAccessDepartment(userId: string, departmentId: string): Promise<boolean> {
    const rows = await this.prisma.$queryRaw<{ hit: number }[]>`
      SELECT 1 AS hit
      FROM "DepartmentManager" dm
      WHERE dm."userId" = ${userId} AND dm."departmentId" = ${departmentId}
      LIMIT 1
    `;
    return rows.length > 0;
  }

  // A manager can access a project if they manage its parent department.
  // Employees never get project-level access - only specific tasks.
  private async canAccessProject(userId: string, projectId: string): Promise<boolean> {
    const rows = await this.prisma.$queryRaw<{ hit: number }[]>`
      SELECT 1 AS hit
      FROM "Project" p
      JOIN "DepartmentManager" dm
        ON dm."departmentId" = p."departmentId" AND dm."userId" = ${userId}
      WHERE p.id = ${projectId}
      LIMIT 1
    `;
    return rows.length > 0;
  }

  // Resolves Task -> Project -> Department in one hop and OR's the two
  // legitimate access paths: manager of the owning department, or employee
  // explicitly assigned to the task itself.
  private async canAccessTask(userId: string, taskId: string): Promise<boolean> {
    const rows = await this.prisma.$queryRaw<{ hit: number }[]>`
      SELECT 1 AS hit
      FROM "Task" t
      JOIN "Project" p ON p.id = t."projectId"
      LEFT JOIN "DepartmentManager" dm
        ON dm."departmentId" = p."departmentId" AND dm."userId" = ${userId}
      LEFT JOIN "TaskAssignee" ta
        ON ta."taskId" = t.id AND ta."userId" = ${userId}
      WHERE t.id = ${taskId} AND (dm.id IS NOT NULL OR ta.id IS NOT NULL)
      LIMIT 1
    `;
    return rows.length > 0;
  }
}
