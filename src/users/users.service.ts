import { Injectable } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { CreateUserDto } from './dto/create-user.dto';

const BCRYPT_ROUNDS = 10;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateUserDto) {
    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);
    const user = await this.prisma.user.create({
      data: { email: dto.email, name: dto.name, role: dto.role, passwordHash },
    });
    const { passwordHash: _omit, ...safe } = user;
    return safe;
  }

  findAll() {
    return this.prisma.user.findMany({
      select: { id: true, email: true, name: true, role: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  assignManagerToDepartment(userId: string, departmentId: string) {
    return this.prisma.departmentManager.upsert({
      where: { userId_departmentId: { userId, departmentId } },
      create: { userId, departmentId },
      update: {},
    });
  }

  unassignManagerFromDepartment(userId: string, departmentId: string) {
    return this.prisma.departmentManager.delete({
      where: { userId_departmentId: { userId, departmentId } },
    });
  }

  assignEmployeeToTask(userId: string, taskId: string) {
    return this.prisma.taskAssignee.upsert({
      where: { userId_taskId: { userId, taskId } },
      create: { userId, taskId },
      update: {},
    });
  }

  unassignEmployeeFromTask(userId: string, taskId: string) {
    return this.prisma.taskAssignee.delete({
      where: { userId_taskId: { userId, taskId } },
    });
  }
}
