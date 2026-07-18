import { Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthenticatedUser } from '../auth/jwt.strategy';
import { ACTIVITY_LOGGED_EVENT } from '../notifications/activity-logged.event';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';

@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventEmitter2,
  ) {}

  create(dto: CreateTaskDto) {
    return this.prisma.task.create({ data: { title: dto.title, projectId: dto.projectId } });
  }

  findAll(user: AuthenticatedUser) {
    if (user.role === Role.ADMIN) {
      return this.prisma.task.findMany({ orderBy: { createdAt: 'desc' } });
    }
    if (user.role === Role.MANAGER) {
      return this.prisma.task.findMany({
        where: { project: { department: { managers: { some: { userId: user.id } } } } },
        orderBy: { createdAt: 'desc' },
      });
    }
    return this.prisma.task.findMany({
      where: { assignees: { some: { userId: user.id } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(id: string) {
    const task = await this.prisma.task.findUnique({
      where: { id },
      include: { assignees: { include: { user: { select: { id: true, name: true } } } } },
    });
    if (!task) throw new NotFoundException('Task not found');
    return task;
  }

  async update(id: string, dto: UpdateTaskDto, actorId: string) {
    const task = await this.prisma.task.update({ where: { id }, data: dto });

    this.events.emit(ACTIVITY_LOGGED_EVENT, {
      resourceType: 'TASK',
      resourceId: task.id,
      projectId: task.projectId,
      action: 'UPDATED',
      actorId,
    });

    return task;
  }

  remove(id: string) {
    return this.prisma.task.delete({ where: { id } });
  }
}
