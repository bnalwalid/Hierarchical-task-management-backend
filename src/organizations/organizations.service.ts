import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateOrganizationDto } from './dto/create-organization.dto';

@Injectable()
export class OrganizationsService {
  constructor(private readonly prisma: PrismaService) {}

  create(dto: CreateOrganizationDto) {
    return this.prisma.organization.create({ data: { name: dto.name } });
  }

  findAll() {
    return this.prisma.organization.findMany({
      include: { _count: { select: { departments: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(id: string) {
    const org = await this.prisma.organization.findUnique({
      where: { id },
      include: { departments: { select: { id: true, name: true } } },
    });
    if (!org) throw new NotFoundException('Organization not found');
    return org;
  }

  remove(id: string) {
    return this.prisma.organization.delete({ where: { id } });
  }
}
