import { Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthenticatedUser } from '../auth/jwt.strategy';
import { ACTIVITY_LOGGED_EVENT } from '../notifications/activity-logged.event';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventEmitter2,
  ) {}

  create(dto: CreateProjectDto) {
    return this.prisma.project.create({
      data: { name: dto.name, departmentId: dto.departmentId },
    });
  }

  findAll(user: AuthenticatedUser) {
    return this.prisma.project.findMany({
      where:
        user.role === Role.ADMIN
          ? undefined
          : { department: { managers: { some: { userId: user.id } } } },
      include: { _count: { select: { tasks: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(id: string) {
    const project = await this.prisma.project.findUnique({
      where: { id },
      include: { tasks: { select: { id: true, title: true, status: true } } },
    });
    if (!project) throw new NotFoundException('Project not found');
    return project;
  }

  async update(id: string, dto: UpdateProjectDto, actorId: string) {
    const project = await this.prisma.project.update({ where: { id }, data: dto });

    // Fire-and-forget: the request doesn't wait on notification plumbing.
    this.events.emit(ACTIVITY_LOGGED_EVENT, {
      resourceType: 'PROJECT',
      resourceId: project.id,
      departmentId: project.departmentId,
      action: 'UPDATED',
      actorId,
    });

    return project;
  }

  remove(id: string) {
    return this.prisma.project.delete({ where: { id } });
  }
}
