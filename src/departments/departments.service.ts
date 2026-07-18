import { Injectable, NotFoundException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthenticatedUser } from '../auth/jwt.strategy';
import { CreateDepartmentDto } from './dto/create-department.dto';
import { UpdateDepartmentDto } from './dto/update-department.dto';

@Injectable()
export class DepartmentsService {
  constructor(private readonly prisma: PrismaService) {}

  create(dto: CreateDepartmentDto) {
    return this.prisma.department.create({
      data: { name: dto.name, organizationId: dto.organizationId },
    });
  }

  findAll(user: AuthenticatedUser) {
    return this.prisma.department.findMany({
      where: user.role === Role.ADMIN ? undefined : { managers: { some: { userId: user.id } } },
      include: { _count: { select: { projects: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(id: string) {
    const department = await this.prisma.department.findUnique({
      where: { id },
      include: { projects: { select: { id: true, name: true } } },
    });
    if (!department) throw new NotFoundException('Department not found');
    return department;
  }

  update(id: string, dto: UpdateDepartmentDto) {
    return this.prisma.department.update({ where: { id }, data: dto });
  }

  remove(id: string) {
    return this.prisma.department.delete({ where: { id } });
  }
}
